"""
live_emotion_pipeline_tracked.py — V3: Production Pipeline with Multi-Person Tracking

Final, feature-complete pipeline for real-time classroom emotion detection.

Key improvements over V2:
  - DeepSORT multi-person tracking (persistent face_id across frames)
  - Batched CNN inference (single predict() call for all faces per frame)
  - Temporal emotion smoothing (sliding window + majority vote, reduces flicker)
  - Live event streaming to FastAPI backend (WebSocket)
  - Session-based logging (one CSV per run with metadata)
  - Flexible model selection (CNN or EfficientNetB2)
  - Frame-skipping with smart label persistence

Architecture:
  1. YOLO detects faces in frame
  2. DeepSORT assigns/tracks face IDs across frames
  3. Batch preprocess confirmed tracks into CNN
  4. Single batched predict() → emotion probabilities
  5. Apply "confused" heuristic and temporal smoothing
  6. Log to CSV and push live events to API

This is the recommended entry point for deployment.
"""

import os
import csv
import json
from datetime import datetime
from deep_sort_realtime.deepsort_tracker import DeepSort
import time
from collections import defaultdict, deque, Counter
import argparse
import threading
import requests
import base64

os.environ.setdefault("YOLO_CONFIG_DIR", os.path.join(os.path.dirname(__file__), ".yolo_config"))

import cv2
import numpy as np
from shared import (
    LOGS_DIR,
    SESSION_CSV_HEADER,
    ensure_session_csv,
    read_active_session_filename,
    session_meta_path,
    session_deleted_marker_path,
    write_active_session_filename,
)

# ------------- ARGUMENT PARSING ------------- #
parser = argparse.ArgumentParser(description="Tracked emotion detection pipeline")
parser.add_argument("--input", default=None,
                    help="Video file path (e.g. classroom.mp4). Omit to use webcam.")
parser.add_argument("--student-cam", type=int, default=1,
                    help="Camera index for student view (top-down). Default: 1")
parser.add_argument("--teacher-cam", type=int, default=0,
                    help="Camera index for teacher view (frontal). Default: 0")
parser.add_argument("--no-teacher", action="store_true",
                    help="Disable teacher tracking (single-camera mode)")
args = parser.parse_args()
input_source = args.input if args.input is not None else args.student_cam


def _open_camera(source):
    if isinstance(source, str):
        return cv2.VideoCapture(source)
    if hasattr(cv2, "CAP_DSHOW") and os.name == "nt":
        return cv2.VideoCapture(source, cv2.CAP_DSHOW)
    return cv2.VideoCapture(source)

SESSION_NAME = None
SESSION_LOG_FILE = None
SESSION_DELETE_MARKER = None


def _set_current_session(session_filename: str, write_pointer: bool = False) -> None:
    global SESSION_NAME, SESSION_LOG_FILE, SESSION_DELETE_MARKER

    session_filename = os.path.basename(session_filename)
    SESSION_NAME = os.path.splitext(session_filename)[0]
    SESSION_LOG_FILE = ensure_session_csv(session_filename, LOGS_DIR, SESSION_CSV_HEADER)
    SESSION_DELETE_MARKER = session_deleted_marker_path(session_filename, LOGS_DIR)
    if write_pointer:
        write_active_session_filename(session_filename, LOGS_DIR)
    print("Session log file:", SESSION_LOG_FILE)


def _bootstrap_session() -> None:
    active_session = read_active_session_filename(LOGS_DIR)
    if active_session:
        active_session = os.path.basename(active_session)
        active_path = os.path.join(LOGS_DIR, active_session)
        if os.path.exists(active_path) and not os.path.exists(session_deleted_marker_path(active_session, LOGS_DIR)):
            _set_current_session(active_session, write_pointer=False)
            return

    generated = f"{datetime.now().strftime('session_%Y-%m-%d_%H-%M-%S_%f')}.csv"
    _set_current_session(generated, write_pointer=True)


_bootstrap_session()


def _session_is_deleted() -> bool:
    return bool(SESSION_DELETE_MARKER) and os.path.exists(SESSION_DELETE_MARKER)


def _session_status() -> str:
    active_session = read_active_session_filename(LOGS_DIR)
    if not active_session:
        return "Live"
    meta_file = session_meta_path(os.path.basename(active_session), LOGS_DIR)
    if not os.path.exists(meta_file):
        return "Live"
    try:
        with open(meta_file, "r", encoding="utf-8") as handle:
            meta = json.load(handle)
        if not isinstance(meta, dict):
            return "Live"
        return str(meta.get("status") or "Live")
    except Exception:
        return "Live"


def _sync_active_session() -> None:
    active_session = read_active_session_filename(LOGS_DIR)
    if not active_session:
        return
    active_session = os.path.basename(active_session)
    current_session = os.path.basename(SESSION_LOG_FILE) if SESSION_LOG_FILE else None
    if current_session != active_session:
        _set_current_session(active_session, write_pointer=False)


def _append_csv_row(row):
    _sync_active_session()
    if _session_is_deleted():
        return False
    with open(SESSION_LOG_FILE, "a", newline="") as log_file:
        csv.writer(log_file).writerow(row)
    return True

# ---------------- CONFIG ---------------- #
CNN_MODEL = "emotion_cnn.h5"
EFFICIENTNET_MODEL = "emotion_efficientnet.keras"

# "cnn"         — original 48x48 grayscale CNN (emotion_cnn.h5)
# "efficientnet" — EfficientNetB2 fine-tuned, 48x48 RGB (emotion_efficientnet.keras)
MODEL_TYPE = "cnn"

# Set to None to disable live pushing (e.g. when api_server is not running)
API_EVENT_URL = "http://127.0.0.1:8000/internal/event"

EMO_CLASSES = ["angry", "disgust", "fear", "happy", "neutral", "sad", "surprise"]

IMG_SIZE = 320
CONF_THRES = 0.30
FACE_PAD = 0.20
PROCESS_EVERY_N_FRAMES = 4
PERSIST_FRAMES = 10
SMOOTHING_WINDOW = 5

# Frame streaming (Option B: base64 JPEG over WebSocket)
STREAM_FRAMES = True
FRAME_STREAM_EVERY_N = 3        # 1 of every N frames sent (~10 fps at 30 fps capture)
FRAME_STREAM_QUALITY = 60       # JPEG quality 1-100
FRAME_STREAM_WIDTH = 640        # downscale before encoding

# ------------- LOAD MODELS --------------- #
HAAR_CASCADE_PATH = os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
print("Loading Haar cascade:", HAAR_CASCADE_PATH)
face_cascade = cv2.CascadeClassifier(HAAR_CASCADE_PATH)
if face_cascade.empty():
    raise RuntimeError(f"Could not load Haar cascade from {HAAR_CASCADE_PATH}")

if MODEL_TYPE == "efficientnet":
    from tensorflow.keras.applications.efficientnet import preprocess_input as efficientnet_preprocess
    from tensorflow.keras.applications import EfficientNetB2
    from tensorflow.keras import layers, Model as KerasModel

    # Rebuild architecture locally to avoid Keras version config mismatch,
    # then load only the weights from the .keras file.
    print("Building EfficientNetB2 architecture...")
    _base = EfficientNetB2(include_top=False, weights=None, input_shape=(48, 48, 3))
    _x = layers.GlobalAveragePooling2D()(_base.output)
    _x = layers.Dense(128, activation="relu")(_x)
    _x = layers.Dropout(0.3)(_x)
    _out = layers.Dense(7, activation="softmax")(_x)
    cnn = KerasModel(inputs=_base.input, outputs=_out)
    if os.path.exists(EFFICIENTNET_MODEL):
        print("Loading EfficientNetB2 weights:", EFFICIENTNET_MODEL)
        cnn.load_weights(EFFICIENTNET_MODEL)
    else:
        print(f"EfficientNet model not found at {EFFICIENTNET_MODEL}; using heuristic fallback")
        cnn = None
else:
    if os.path.exists(CNN_MODEL):
        print("Loading CNN:", CNN_MODEL)
        from tensorflow.keras.models import load_model
        cnn = load_model(CNN_MODEL)
    else:
        print(f"CNN model not found at {CNN_MODEL}; using heuristic fallback")
        cnn = None

# ----------- INIT DEEPSORT TRACKER ----------- #
tracker = DeepSort(max_age=30, n_init=2)


# --------- CONFUSED EMOTION LOGIC -------- #
def get_final_emotion(probs, classes):
    angry, disgust, fear, happy, neutral, sad, surprise = probs
    max_prob = max(probs)
    main_label = classes[np.argmax(probs)]

    if max_prob > 0.45:
        return main_label, max_prob

    if neutral > 0.25 and (surprise > 0.20 or fear > 0.20 or sad > 0.20):
        triggered = [neutral] + [v for v in (surprise, fear, sad) if v > 0.20]
        return "confused", float(sum(triggered)) / len(triggered)

    if max_prob < 0.15:
        return "unknown", max_prob

    return main_label, max_prob


def heuristic_emotion_probs(face_img):
    """Fallback emotion scoring when no trained model file is available."""
    gray = cv2.cvtColor(face_img, cv2.COLOR_BGR2GRAY)
    brightness = float(np.mean(gray))
    contrast = float(np.std(gray))

    probs = np.full(len(EMO_CLASSES), 0.02, dtype=np.float32)

    if brightness >= 170:
        probs = np.array([0.03, 0.02, 0.03, 0.72, 0.12, 0.03, 0.05], dtype=np.float32)
    elif brightness >= 135:
        probs = np.array([0.03, 0.02, 0.05, 0.12, 0.62, 0.08, 0.08], dtype=np.float32)
    elif brightness >= 100:
        if contrast >= 50:
            probs = np.array([0.04, 0.03, 0.08, 0.08, 0.34, 0.18, 0.25], dtype=np.float32)
        else:
            probs = np.array([0.03, 0.02, 0.04, 0.10, 0.46, 0.22, 0.13], dtype=np.float32)
    elif brightness >= 70:
        probs = np.array([0.10, 0.05, 0.18, 0.05, 0.28, 0.24, 0.10], dtype=np.float32)
    else:
        if contrast >= 45:
            probs = np.array([0.30, 0.08, 0.22, 0.02, 0.12, 0.22, 0.04], dtype=np.float32)
        else:
            probs = np.array([0.12, 0.04, 0.12, 0.02, 0.14, 0.46, 0.10], dtype=np.float32)

    probs = probs / probs.sum()
    return probs

#----------TIGHTNING BOX AROUND DETECTED FACES-----#
def tighten_box(x1,y1,x2,y2):
    w=x2-x1
    h=y2-y1
    size=min(w,h)

    if size<60:
        shrink=0.35
    elif size<120:
        shrink=0.25
    else:
        shrink=0.15

    dx=int(w*shrink/2)
    dy=int(h*shrink/2)

    x1+=dx;y1+=dy;x2-=dx;y2-=dy

    h=y2-y1
    w=x2-x1
    if h>1.3*w:
        excess=int((h-1.3*w)/2)
        y1+=excess;y2-=excess

    return x1,y1,x2,y2


# ------------- PREPROCESS FACE ------------- #
def preprocess_face(face_img):
    """For MODEL_TYPE='cnn': 48x48 grayscale, normalised to [0,1]."""
    gray = cv2.cvtColor(face_img, cv2.COLOR_BGR2GRAY)
    resized = cv2.resize(gray, (48, 48))
    scaled = resized.astype(np.float32) / 255.0
    x = scaled.reshape(1, 48, 48, 1)
    return x


def preprocess_face_efficientnet(face_img):
    """For MODEL_TYPE='efficientnet': 48x48 RGB in [0,255], passed through
    EfficientNet's preprocess_input (normalisation happens inside the model)."""
    rgb = cv2.cvtColor(face_img, cv2.COLOR_BGR2RGB)
    resized = cv2.resize(rgb, (48, 48))
    x = resized.astype(np.float32)
    x = efficientnet_preprocess(x)
    return x.reshape(1, 48, 48, 3)


# ---------------- LOGGING ---------------- #
def log_emotion_with_id(frame_number, face_id, label, prob, box):
    x1, y1, x2, y2 = box
    if not _append_csv_row([
        datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f"),
        frame_number,
        face_id,
        label,
        round(prob, 4),
        x1, y1, x2, y2
    ]):
        raise SystemExit("Session deleted")


# ---------------- LIVE EVENT PUSH ---------------- #
def _post_event(payload):
    try:
        requests.post(API_EVENT_URL, json=payload, timeout=0.5)
    except Exception:
        pass  # api_server not running — silently skip

def push_frame(frame_bgr, camera_name, frame_number):
    """Encode frame as base64 JPEG and push to API as a frame event."""
    if API_EVENT_URL is None or not STREAM_FRAMES:
        return
    h, w = frame_bgr.shape[:2]
    if w > FRAME_STREAM_WIDTH:
        new_h = int(h * FRAME_STREAM_WIDTH / w)
        frame_bgr = cv2.resize(frame_bgr, (FRAME_STREAM_WIDTH, new_h))
    ok, buf = cv2.imencode(".jpg", frame_bgr,
                           [cv2.IMWRITE_JPEG_QUALITY, FRAME_STREAM_QUALITY])
    if not ok:
        return
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    payload = {
        "type": "frame",
        "camera": camera_name,
        "frame": frame_number,
        "jpeg": f"data:image/jpeg;base64,{b64}",
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f"),
    }
    threading.Thread(target=_post_event, args=(payload,), daemon=True).start()


def push_live_event(frame_number, face_id, label, prob):
    if API_EVENT_URL is None:
        return
    payload = {
        "type":       "student",
        "frame":      frame_number,
        "face_id":    face_id,
        "emotion":    label,
        "confidence": round(float(prob), 4),
        "timestamp":  datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f"),
    }
    threading.Thread(target=_post_event, args=(payload,), daemon=True).start()


# ------------- DRAW LABEL ---------------- #
def draw_label(frame, x1, y1, x2, y2, label, prob, face_id):
    text = f"ID:{face_id} {label} {prob:.2f}"
    cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 0), 2)
    (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 1)
    cv2.rectangle(frame, (x1, max(0, y1 - 22)), (x1 + tw + 4, y1), (0, 255, 0), -1)
    cv2.putText(frame, text, (x1 + 2, y1 - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 1)


# ------------- WEBCAM LOOP ------------- #
# ----------- START TEACHER TRACKER ----------- #
teacher_tracker = None
if not args.no_teacher and args.input is None:
    from teacher_tracker_module import TeacherTracker
    teacher_tracker = TeacherTracker(
        camera_index=args.teacher_cam,
        api_url=API_EVENT_URL,
        show_window=True,
        use_external_frames=(args.teacher_cam == input_source),
        status_getter=_session_status,
    )
    teacher_tracker.start()
    if teacher_tracker.use_external_frames:
        print(f"Teacher tracker using shared frames from camera {input_source}")
    else:
        print(f"Teacher tracker started on camera {args.teacher_cam}")

if isinstance(input_source, str):
    print(f"Student input source: file — {input_source}")
    cap = _open_camera(input_source)
else:
    print(f"Student input source: webcam (index {input_source})")
    cap = _open_camera(input_source)
    print(f"Student camera started on camera {input_source}")

if not cap.isOpened():
    print(f"Error: could not open student camera {input_source}")
    if teacher_tracker:
        teacher_tracker.stop()
    exit()

frame_idx = 0
fps = 0.0
fps_timer = time.time()
fps_frame_count = 0
prev_boxes = []
prev_labels = []
prev_ttl = 0
total_detections = 0
seen_ids = set()
emotion_history = defaultdict(lambda: deque(maxlen=SMOOTHING_WINDOW))

print("Tracking & Emotion Detection Running — Press Q to quit")

cv2.namedWindow("Tracked Emotion Detection", cv2.WINDOW_NORMAL)
cv2.resizeWindow("Tracked Emotion Detection", 960, 720)


try:
    while True:
        status = _session_status()
        if _session_is_deleted() or status == "Ended":
            print("Session deleted marker detected; stopping pipeline.")
            break

        ret, frame = cap.read()
        if not ret:
            break

        frame_idx += 1

        if teacher_tracker and teacher_tracker.use_external_frames and status == "Live":
            teacher_tracker.process_frame(frame)

        if status == "Paused":
            if prev_ttl > 0:
                for (b, lab) in zip(prev_boxes, prev_labels):
                    draw_label(frame, b[0], b[1], b[2], b[3], lab[0], lab[1], lab[2])

            overlay = "SESSION PAUSED"
            (tw, th), _ = cv2.getTextSize(overlay, cv2.FONT_HERSHEY_SIMPLEX, 0.9, 2)
            x = max(10, (frame.shape[1] - tw) // 2)
            y = 50
            cv2.rectangle(frame, (x - 12, y - 28), (x + tw + 12, y + 12), (0, 0, 0), -1)
            cv2.putText(frame, overlay, (x, y), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 255, 255), 2)

            fps_frame_count += 1
            if time.time() - fps_timer >= 1.0:
                fps = fps_frame_count / (time.time() - fps_timer)
                fps_frame_count = 0
                fps_timer = time.time()
            cv2.putText(frame, f"FPS: {fps:.1f}", (10, 30),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2)
            cv2.imshow("Tracked Emotion Detection", frame)
            if frame_idx % FRAME_STREAM_EVERY_N == 0:
                push_frame(frame, "students", frame_idx)
            if cv2.waitKey(1) & 0xFF == ord('q'):
                break
            continue

        # skip frames to speed up
        if frame_idx % PROCESS_EVERY_N_FRAMES != 0:
            if prev_ttl > 0:
                for (b, lab) in zip(prev_boxes, prev_labels):
                    draw_label(frame, b[0], b[1], b[2], b[3], lab[0], lab[1], lab[2])
                prev_ttl -= 1

            fps_frame_count += 1
            if time.time() - fps_timer >= 1.0:
                fps = fps_frame_count / (time.time() - fps_timer)
                fps_frame_count = 0
                fps_timer = time.time()
            cv2.putText(frame, f"FPS: {fps:.1f}", (10, 30),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2)
            cv2.imshow("Tracked Emotion Detection", frame)
            if frame_idx % FRAME_STREAM_EVERY_N == 0:
                push_frame(frame, "students", frame_idx)
            if cv2.waitKey(1) & 0xFF == ord('q'):
                break
            continue

        # Haar cascade face detection (offline, no external weights required)
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = face_cascade.detectMultiScale(
            gray,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(40, 40),
        )

        detections = []
        for (x, y, w, h) in faces:
            x1, y1, x2, y2 = tighten_box(x, y, x + w, y + h)
            x1 = max(0, x1)
            y1 = max(0, y1)
            x2 = min(frame.shape[1] - 1, x2)
            y2 = min(frame.shape[0] - 1, y2)
            w = x2 - x1
            h = y2 - y1
            if w <= 0 or h <= 0:
                continue
            detections.append(([x1, y1, w, h], 0.99, 0))

        # DeepSORT tracking
        tracks = tracker.update_tracks(detections, frame=frame)

        detected_boxes = []
        detected_labels = []

        # Pass 1: collect all valid face crops without calling CNN yet
        pending = []  # list of (track_id, tight_box, preprocessed_array)
        for track in tracks:
            if not track.is_confirmed():
                continue

            track_id = track.track_id
            x1, y1, x2, y2 = map(int, track.to_ltrb())

            # ---------- TIGHT BOX (for drawing + tracking) ----------
            tight_x1 = max(0, x1)
            tight_y1 = max(0, y1)
            tight_x2 = min(frame.shape[1] - 1, x2)
            tight_y2 = min(frame.shape[0] - 1, y2)

            # ---------- PADDED BOX (for emotion CNN only) ----------
            w = tight_x2 - tight_x1
            h = tight_y2 - tight_y1

            pad_x = int(w * FACE_PAD)
            pad_y = int(h * FACE_PAD)

            emo_x1 = max(0, tight_x1 - pad_x)
            emo_y1 = max(0, tight_y1 - pad_y)
            emo_x2 = min(frame.shape[1] - 1, tight_x2 + pad_x)
            emo_y2 = min(frame.shape[0] - 1, tight_y2 + pad_y)

            face = frame[emo_y1:emo_y2, emo_x1:emo_x2]
            if face.size == 0:
                continue
            if (emo_x2 - emo_x1) < 20 or (emo_y2 - emo_y1) < 20:
                continue

            preprocessed = (preprocess_face_efficientnet(face)
                            if MODEL_TYPE == "efficientnet"
                            else preprocess_face(face))
            pending.append((track_id, (tight_x1, tight_y1, tight_x2, tight_y2), face, preprocessed))

        # Pass 2: single batched CNN call, then log and store results
        if pending:
            if cnn is not None:
                batch = np.concatenate([p[3] for p in pending], axis=0)
                all_probs = cnn.predict(batch, verbose=0)
            else:
                all_probs = [heuristic_emotion_probs(p[2]) for p in pending]

            for pending_item, probs in zip(pending, all_probs):
                track_id, tight_box, _, _ = pending_item
                label, prob = get_final_emotion(probs, EMO_CLASSES)
                emotion_history[track_id].append(label)
                smoothed_label = Counter(emotion_history[track_id]).most_common(1)[0][0]
                detected_boxes.append(tight_box)
                detected_labels.append((smoothed_label, prob, track_id))
                log_emotion_with_id(frame_idx, track_id, smoothed_label, prob, tight_box)
                push_live_event(frame_idx, track_id, smoothed_label, prob)
                total_detections += 1
                seen_ids.add(track_id)

        # persistence
        if len(detected_boxes) > 0:
            prev_boxes = detected_boxes
            prev_labels = detected_labels
            prev_ttl = PERSIST_FRAMES
        else:
            if prev_ttl > 0:
                prev_ttl -= 1

        # draw
        if len(detected_boxes) > 0:
            for (b, lab) in zip(detected_boxes, detected_labels):
                draw_label(frame, b[0], b[1], b[2], b[3], lab[0], lab[1], lab[2])
        else:
            for (b, lab) in zip(prev_boxes, prev_labels):
                draw_label(frame, b[0], b[1], b[2], b[3], lab[0], lab[1], lab[2])

        fps_frame_count += 1
        if time.time() - fps_timer >= 1.0:
            fps = fps_frame_count / (time.time() - fps_timer)
            fps_frame_count = 0
            fps_timer = time.time()
        cv2.putText(frame, f"FPS: {fps:.1f}", (10, 30),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2)
        cv2.imshow("Tracked Emotion Detection", frame)
        if frame_idx % FRAME_STREAM_EVERY_N == 0:
            push_frame(frame, "students", frame_idx)
        if cv2.waitKey(1) & 0xFF == ord('q'):
            break

finally:
    if teacher_tracker:
        teacher_tracker.stop()
    print("\n===== SESSION SUMMARY =====")
    print(f"Log file:          {SESSION_LOG_FILE}")
    print(f"Frames captured:   {frame_idx}")
    print(f"Total detections:  {total_detections}")
    print(f"Unique faces seen: {len(seen_ids)}")
    if teacher_tracker:
        print(f"Teacher tracker:   stopped")
    print("===========================\n")
    cap.release()
    cv2.destroyAllWindows()
