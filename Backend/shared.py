# shared.py — shared constants used across analytics, api_server, and engagement_timeline

import glob
import os

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
LOGS_DIR = os.path.join(PROJECT_ROOT, "logs")
LOGS_GLOB = os.path.join(LOGS_DIR, "session_*.csv")
ACTIVE_SESSION_POINTER = os.path.join(LOGS_DIR, "current_session.txt")

SESSION_CSV_HEADER = ["timestamp", "frame", "face_id", "emotion", "confidence", "x1", "y1", "x2", "y2"]

WEIGHTS = {
    "happy": 1.0,
    "surprise": 0.7,
    "neutral": 0.6,
    "confused": 0.4,
    "sad": 0.2,
    "fear": 0.1,
    "angry": 0.1,
    "disgust": 0.1,
    "unknown": 0.0
}

def calculate_engagement(emotion):
    return WEIGHTS.get(emotion, 0.0)


def session_deleted_marker_path(session_filename, base_dir=LOGS_DIR):
    base, _ = os.path.splitext(session_filename)
    return os.path.join(base_dir, f"{base}.deleted")


def session_meta_path(session_filename, base_dir=LOGS_DIR):
    base, _ = os.path.splitext(session_filename)
    return os.path.join(base_dir, f"{base}.json")


def ensure_session_csv(session_filename, base_dir=LOGS_DIR, header=None):
    os.makedirs(base_dir, exist_ok=True)
    session_path = os.path.join(base_dir, session_filename)
    if not os.path.exists(session_path) or os.path.getsize(session_path) == 0:
        import csv

        with open(session_path, "w", newline="", encoding="utf-8") as handle:
            csv.writer(handle).writerow(header or SESSION_CSV_HEADER)
    return session_path


def read_active_session_filename(base_dir=LOGS_DIR):
    pointer_path = ACTIVE_SESSION_POINTER if base_dir == LOGS_DIR else os.path.join(base_dir, "current_session.txt")
    if not os.path.exists(pointer_path):
        return None
    try:
        with open(pointer_path, "r", encoding="utf-8") as handle:
            value = handle.read().strip()
            return value or None
    except Exception:
        return None


def write_active_session_filename(session_filename, base_dir=LOGS_DIR):
    pointer_path = ACTIVE_SESSION_POINTER if base_dir == LOGS_DIR else os.path.join(base_dir, "current_session.txt")
    os.makedirs(base_dir, exist_ok=True)
    with open(pointer_path, "w", encoding="utf-8") as handle:
        handle.write(session_filename)
    return pointer_path


def select_session_file():
    files = sorted(glob.glob(LOGS_GLOB), key=os.path.getctime)

    if not files:
        print("\n❌ No session files found.\nRun the tracked pipeline first to generate a session CSV.\n")
        return None

    print("\nAvailable Sessions:\n")
    for i, f in enumerate(files):
        print(f"{i}: {os.path.basename(f)}")

    while True:
        try:
            choice = int(input("\nSelect session number: "))
            if 0 <= choice < len(files):
                return files[choice]
            print("Invalid choice, try again.")
        except EOFError:
            return None
        except ValueError:
            print("Invalid choice, try again.")
