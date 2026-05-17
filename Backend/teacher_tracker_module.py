"""
teacher_tracker_module.py - OpenCV-based teacher tracking fallback.

This version does not depend on MediaPipe, so it can run in an offline
Windows environment and still emit teacher state + frame events to the
FastAPI backend.
"""

import base64
import os
import threading
import time
from collections import deque
from datetime import datetime

import cv2
import numpy as np
import requests

POSITION_HISTORY_LEN = 15
FRAME_STREAM_EVERY_N = 3
FRAME_STREAM_QUALITY = 60
FRAME_STREAM_WIDTH = 640


def _open_camera(index: int):
    if hasattr(cv2, "CAP_DSHOW") and os.name == "nt":
        return cv2.VideoCapture(index, cv2.CAP_DSHOW)
    return cv2.VideoCapture(index)


class TeacherTracker:
    def __init__(
        self,
        camera_index=0,
        api_url="http://127.0.0.1:8000/internal/event",
        show_window=True,
        stream_frames=True,
        use_external_frames=False,
        status_getter=None,
    ):
        self.camera_index = camera_index
        self.api_url = api_url
        self.show_window = show_window and not use_external_frames
        self.stream_frames = stream_frames
        self.use_external_frames = use_external_frames
        self.status_getter = status_getter

        self.face_cascade = cv2.CascadeClassifier(
            cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        )
        if self.face_cascade.empty():
            raise RuntimeError("Could not load OpenCV Haar cascade for teacher tracking")

        self.position_history = deque(maxlen=POSITION_HISTORY_LEN)
        self._running = False
        self._thread = None
        self.frame_idx = 0
        self.latest_state = {}

    def _session_status(self):
        if callable(self.status_getter):
            try:
                return str(self.status_getter() or "Live")
            except Exception:
                return "Live"
        return "Live"

    def _classify_posture(self, face_box, frame_h):
        _, y, _, h = face_box
        rel_height = h / max(frame_h, 1)
        if rel_height > 0.38:
            return "standing"
        if rel_height > 0.22:
            return "leaning"
        return "sitting"

    def _classify_movement(self):
        if len(self.position_history) < 5:
            return "stationary"

        recent = list(self.position_history)[-5:]
        dx = max(p[0] for p in recent) - min(p[0] for p in recent)
        dy = max(p[1] for p in recent) - min(p[1] for p in recent)
        total = float(np.sqrt(dx**2 + dy**2))

        if total > 0.06:
            return "pacing"
        if total > 0.02:
            return "gesturing"
        return "stationary"

    def _classify_gesture(self, movement):
        if movement == "pacing":
            return "writing"
        if movement == "gesturing":
            return "pointing"
        return "arms_down"

    def _classify_facing(self, face_box, frame_w):
        x, _, w, _ = face_box
        cx = x + (w / 2)
        if cx < frame_w * 0.4:
            return "board"
        if cx > frame_w * 0.6:
            return "students"
        return "students"

    def _compute_centre(self, face_box, frame_w, frame_h):
        x, y, w, h = face_box
        cx = (x + w / 2) / max(frame_w, 1)
        cy = (y + h / 2) / max(frame_h, 1)
        return round(float(cx), 4), round(float(cy), 4)

    def _push_event(self, state):
        if self.api_url is None:
            return
        payload = {
            "type": "teacher",
            "frame": self.frame_idx,
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f"),
            **state,
        }
        try:
            requests.post(self.api_url, json=payload, timeout=0.5)
        except Exception:
            pass

    def _push_frame(self, frame_bgr):
        if self.api_url is None or not self.stream_frames:
            return
        h, w = frame_bgr.shape[:2]
        if w > FRAME_STREAM_WIDTH:
            new_h = int(h * FRAME_STREAM_WIDTH / w)
            frame_bgr = cv2.resize(frame_bgr, (FRAME_STREAM_WIDTH, new_h))
        ok, buf = cv2.imencode(".jpg", frame_bgr, [cv2.IMWRITE_JPEG_QUALITY, FRAME_STREAM_QUALITY])
        if not ok:
            return
        b64 = base64.b64encode(buf.tobytes()).decode("ascii")
        payload = {
            "type": "frame",
            "camera": "teacher",
            "frame": self.frame_idx,
            "jpeg": f"data:image/jpeg;base64,{b64}",
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f"),
        }
        try:
            requests.post(self.api_url, json=payload, timeout=0.5)
        except Exception:
            pass

    def _process_frame(self, frame):
        self.frame_idx += 1
        h, w = frame.shape[:2]

        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = self.face_cascade.detectMultiScale(
            gray,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(40, 40),
        )

        state = {
            "detected": bool(len(faces)),
            "position": None,
            "posture": "unknown",
            "movement": self._classify_movement(),
            "gesture": "arms_down",
            "facing": "unknown",
        }

        if len(faces):
            face_box = max(faces, key=lambda b: b[2] * b[3])
            x, y, fw, fh = face_box
            self.position_history.append(self._compute_centre(face_box, w, h))
            state["position"] = self._compute_centre(face_box, w, h)
            state["posture"] = self._classify_posture(face_box, h)
            state["facing"] = self._classify_facing(face_box, w)
            state["gesture"] = self._classify_gesture(state["movement"])
            cv2.rectangle(frame, (x, y), (x + fw, y + fh), (59, 130, 246), 2)
            cv2.putText(
                frame,
                f"Teacher {state['posture']} | {state['movement']}",
                (max(10, x), max(25, y - 10)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.55,
                (255, 255, 255),
                2,
            )
        else:
            self.position_history.append((0.5, 0.5))

        self.latest_state = state
        threading.Thread(target=self._push_event, args=(state,), daemon=True).start()

        if self.show_window:
            cv2.imshow("Teacher Tracker", frame)

        if self.frame_idx % FRAME_STREAM_EVERY_N == 0:
            threading.Thread(target=self._push_frame, args=(frame.copy(),), daemon=True).start()

        return state

    def _run_loop(self):
        cap = _open_camera(self.camera_index)
        if not cap.isOpened():
            print(f"[TeacherTracker] Cannot open camera {self.camera_index}")
            return

        print(f"[TeacherTracker] Running on camera {self.camera_index}")

        if self.show_window:
            cv2.namedWindow("Teacher Tracker", cv2.WINDOW_NORMAL)
            cv2.resizeWindow("Teacher Tracker", 640, 480)

        fps = 0.0
        fps_timer = time.time()
        fps_count = 0

        try:
            while self._running:
                ret, frame = cap.read()
                if not ret:
                    time.sleep(0.02)
                    continue

                if self._session_status() == "Paused":
                    self.frame_idx += 1
                    if self.show_window:
                        cv2.imshow("Teacher Tracker", frame)
                    if self.frame_idx % FRAME_STREAM_EVERY_N == 0:
                        threading.Thread(target=self._push_frame, args=(frame.copy(),), daemon=True).start()
                    if self.show_window and cv2.waitKey(1) & 0xFF == ord("q"):
                        break
                    continue

                state = self._process_frame(frame)

                if self.show_window:
                    fps_count += 1
                    if time.time() - fps_timer >= 1.0:
                        fps = fps_count / (time.time() - fps_timer)
                        fps_count = 0
                        fps_timer = time.time()
                    cv2.putText(
                        frame,
                        f"FPS: {fps:.1f}",
                        (10, 30),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.8,
                        (0, 255, 0),
                        2,
                    )
                    cv2.imshow("Teacher Tracker", frame)

                if self.frame_idx % FRAME_STREAM_EVERY_N == 0:
                    pass

                if self.show_window and cv2.waitKey(1) & 0xFF == ord("q"):
                    break
        finally:
            cap.release()
            if self.show_window:
                cv2.destroyWindow("Teacher Tracker")
            print(f"[TeacherTracker] Stopped camera {self.camera_index}")

    def start(self):
        if self._running:
            return
        self._running = True
        if self.use_external_frames:
            print("[TeacherTracker] Using external frames from student camera")
            return
        self._thread = threading.Thread(target=self._run_loop, daemon=True)
        self._thread.start()

    def process_frame(self, frame):
        if not self._running:
            return None
        if self._session_status() == "Paused":
            return None
        frame_copy = frame.copy()
        return self._process_frame(frame_copy)

    def stop(self):
        self._running = False
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)
