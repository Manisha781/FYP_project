# api_server.py

from dotenv import load_dotenv
load_dotenv()

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session
from datetime import datetime
import asyncio
import glob
import os
import json
import subprocess
import sys
import time
import pandas as pd
import numpy as np
import anthropic

from db import init_db, SessionLocal, get_db, User
from auth import (
    hash_password, verify_password, create_access_token,
    get_current_user, seed_admin_if_empty, normalize_email,
    get_user_by_email,
)

app = FastAPI()

# ------------------------------
# DB init + seed default admin
# ------------------------------
init_db()
_seed_email = os.getenv("ADMIN_EMAIL", "teacher@local")
_seed_pw = os.getenv("ADMIN_PASSWORD", "changeme")
with SessionLocal() as _db:
    seed_admin_if_empty(_db, _seed_email, _seed_pw)

# Allow the local frontend dev server to call the API.
# We use Bearer tokens in headers, so cookies/credentials are not needed.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

from shared import (
    SESSION_CSV_HEADER,
    calculate_engagement,
    ensure_session_csv,
    LOGS_DIR,
    LOGS_GLOB,
    read_active_session_filename,
    session_deleted_marker_path,
    write_active_session_filename,
)
BACKEND_LOGS_DIR = os.path.join(os.path.dirname(__file__), "logs")
SESSION_SEARCH_DIRS = [LOGS_DIR, BACKEND_LOGS_DIR]
BACKEND_DIR = os.path.dirname(__file__)
PIPELINE_SCRIPT = os.path.join(BACKEND_DIR, "live_emotion_pipeline_tracked.py")
PIPELINE_PYTHON = os.getenv("PIPELINE_PYTHON") or os.path.join(BACKEND_DIR, ".venvml", "Scripts", "python.exe")
PIPELINE_PROCESS: subprocess.Popen | None = None
PIPELINE_SESSION: str | None = None


def _load_session_dataframe(file_path: str) -> pd.DataFrame:
    df = pd.read_csv(file_path)

    if df.empty:
        return df

    # Drop accidental repeated header rows or other non-data rows that can
    # appear if the pipeline restarts or a CSV is truncated mid-write.
    for column in ["timestamp", "frame", "face_id", "emotion", "confidence", "x1", "y1", "x2", "y2"]:
        if column in df.columns:
            df = df[df[column].astype(str).str.lower() != column]

    if "emotion" in df.columns:
        df["emotion"] = df["emotion"].astype(str).str.strip().str.lower()
        df = df[df["emotion"].ne("") & df["emotion"].ne("nan")]

    return df.reset_index(drop=True)


def _latest_session_file() -> str | None:
    files = []
    for folder in SESSION_SEARCH_DIRS:
        files.extend(glob.glob(os.path.join(folder, "session_*.csv")))
    files = sorted(set(files), key=os.path.getctime)
    return files[-1] if files else None


def _session_meta_path(session_filename: str, base_dir: str = LOGS_DIR) -> str:
    base, _ = os.path.splitext(session_filename)
    return os.path.join(base_dir, f"{base}.json")


def _load_session_meta(session_filename: str) -> dict:
    for base_dir in (LOGS_DIR, BACKEND_LOGS_DIR):
        meta_path = _session_meta_path(session_filename, base_dir)
        if not os.path.exists(meta_path):
            continue
        try:
            with open(meta_path, "r", encoding="utf-8") as meta_file:
                data = json.load(meta_file)
                return data if isinstance(data, dict) else {}
        except Exception:
            return {}
    return {}


def _load_best_session_meta(session_filename: str) -> dict:
    return _load_session_meta(session_filename)


def _resolve_session_file(session_filename: str) -> str | None:
    for folder in SESSION_SEARCH_DIRS:
        file_path = os.path.join(folder, session_filename)
        if os.path.exists(file_path):
            return file_path
    return None


def _pipeline_is_running() -> bool:
    global PIPELINE_PROCESS
    if PIPELINE_PROCESS is None:
        return False
    return PIPELINE_PROCESS.poll() is None


def _stop_pipeline_process() -> None:
    global PIPELINE_PROCESS, PIPELINE_SESSION
    if PIPELINE_PROCESS is None:
        PIPELINE_SESSION = None
        return

    if PIPELINE_PROCESS.poll() is None:
        try:
          PIPELINE_PROCESS.terminate()
          PIPELINE_PROCESS.wait(timeout=8)
        except Exception:
          try:
              PIPELINE_PROCESS.kill()
          except Exception:
              pass
    PIPELINE_PROCESS = None
    PIPELINE_SESSION = None


def _start_pipeline_process(session_filename: str) -> dict:
    global PIPELINE_PROCESS, PIPELINE_SESSION

    if _pipeline_is_running():
        current = os.path.basename(PIPELINE_SESSION or session_filename)
        if current == os.path.basename(session_filename):
            return {"running": True, "session": current, "started": False}
        _stop_pipeline_process()

    if not os.path.exists(PIPELINE_PYTHON):
        raise HTTPException(status_code=500, detail="ML Python runtime not found")
    if not os.path.exists(PIPELINE_SCRIPT):
        raise HTTPException(status_code=500, detail="Camera pipeline script not found")

    cmd = [PIPELINE_PYTHON, PIPELINE_SCRIPT, "--student-cam", "1", "--teacher-cam", "0"]
    PIPELINE_PROCESS = subprocess.Popen(cmd, cwd=BACKEND_DIR)
    PIPELINE_SESSION = session_filename
    return {"running": True, "session": session_filename, "started": True}


def _session_is_deleted(session_filename: str) -> bool:
    for folder in SESSION_SEARCH_DIRS:
        if os.path.exists(session_deleted_marker_path(session_filename, folder)):
            return True
    return False


def _mark_session_deleted(session_filename: str) -> list[str]:
    markers = []
    for folder in SESSION_SEARCH_DIRS:
        marker_path = session_deleted_marker_path(session_filename, folder)
        os.makedirs(folder, exist_ok=True)
        with open(marker_path, "w", encoding="utf-8") as marker_file:
            marker_file.write(datetime.utcnow().isoformat())
        markers.append(marker_path)
    return markers


def _save_session_meta(session_filename: str, payload: dict) -> None:
    os.makedirs(LOGS_DIR, exist_ok=True)
    meta_path = _session_meta_path(session_filename)
    with open(meta_path, "w", encoding="utf-8") as meta_file:
        json.dump(payload, meta_file, indent=2)


def _update_active_session_status(status: str) -> tuple[str | None, dict]:
    current_session = read_active_session_filename(LOGS_DIR)
    if not current_session:
        raise HTTPException(status_code=400, detail="No active session")

    session_name = os.path.basename(current_session)
    if _session_is_deleted(session_name):
        raise HTTPException(status_code=400, detail="Session deleted")

    file_path = _resolve_session_file(session_name)
    if not file_path:
        raise HTTPException(status_code=404, detail="Session not found")

    meta = _load_session_meta(session_name)
    meta.update({
        "session": session_name,
        "status": status,
        "updated_at": datetime.utcnow().isoformat(),
    })
    _save_session_meta(session_name, meta)
    return session_name, meta


CLASS_CONFIG = {
    "classes": ["BSCS-B1", "BSCS-B2", "BSSE-A1", "BSIT-C1"],
    "rooms": ["Lab 1", "Lab 2", "Lab 3", "Lab 4", "Room 101"],
    "sections": {
        "BSCS-B1": ["Section A", "Section B"],
        "BSCS-B2": ["Section A", "Section B"],
        "BSSE-A1": ["Section A", "Section B"],
        "BSIT-C1": ["Section A", "Section B"],
    },
}

# ------------------------------
# WebSocket connection manager
# ------------------------------
class ConnectionManager:
    def __init__(self):
        self.active: list[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: WebSocket):
        self.active.remove(ws)

    async def broadcast(self, message: dict):
        dead = []
        for ws in self.active:
            try:
                await ws.send_text(json.dumps(message))
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.active.remove(ws)

manager = ConnectionManager()


# ------------------------------
# Auth: schemas + endpoints
# ------------------------------
class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    id: int
    email: str
    name: str | None = None

    class Config:
        from_attributes = True


class AuthPayload(BaseModel):
    name: str | None = None
    email: EmailStr
    password: str


class ResetPasswordPayload(BaseModel):
    email: EmailStr
    new_password: str


class SessionMetadataPayload(BaseModel):
    class_name: str
    section: str | None = None
    room: str | None = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


@app.post("/auth/login", response_model=AuthResponse)
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = get_user_by_email(db, form.username)
    if not user or not verify_password(form.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = create_access_token(user.id, user.email)
    return AuthResponse(access_token=token, user=user)


@app.post("/auth/signup", response_model=AuthResponse, status_code=201)
def signup(payload: AuthPayload, db: Session = Depends(get_db)):
    email = normalize_email(str(payload.email))
    existing_user = get_user_by_email(db, email)
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered")

    user = User(
        email=email,
        password_hash=hash_password(payload.password),
        name=payload.name.strip() if payload.name and payload.name.strip() else None,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.email)
    return AuthResponse(access_token=token, user=user)


@app.post("/auth/reset-password")
def reset_password(payload: ResetPasswordPayload, db: Session = Depends(get_db)):
    user = get_user_by_email(db, payload.email)
    if not user:
        raise HTTPException(status_code=404, detail="No account found for this email")

    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"message": "Password updated successfully"}


@app.get("/auth/me", response_model=UserOut)
def me(current: User = Depends(get_current_user)):
    return current


# ------------------------------
# Endpoint: Live WebSocket stream
# ------------------------------
@app.websocket("/ws/live")
async def ws_live(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()  # keep connection alive; pipeline pushes events
    except WebSocketDisconnect:
        manager.disconnect(websocket)


# ------------------------------
# Latest teacher state (for polling)
# ------------------------------
latest_teacher_state: dict = {}


# ------------------------------
# Internal: receive event from pipeline
# ------------------------------
@app.post("/internal/event")
async def receive_event(event: dict):
    global latest_teacher_state
    if event.get("type") == "teacher":
        latest_teacher_state = event
    await manager.broadcast(event)
    return {"ok": True}


# ------------------------------
# Endpoint: Current teacher state
# ------------------------------
@app.get("/teacher/state")
def get_teacher_state(_: User = Depends(get_current_user)):
    if not latest_teacher_state:
        return {"detected": False}
    return latest_teacher_state


# ------------------------------
# Endpoint: Get all session files
# ------------------------------
@app.get("/sessions")
def get_sessions(_: User = Depends(get_current_user)):
    files = []
    for folder in SESSION_SEARCH_DIRS:
        files.extend(glob.glob(os.path.join(folder, "session_*.csv")))
    files = sorted(set(files), key=os.path.getctime, reverse=True)
    sessions = []
    for file_path in files:
        df = _load_session_dataframe(file_path)
        sessions.append(os.path.basename(file_path))
    return {"sessions": sessions}


# ------------------------------
# Endpoint: Class configuration
# ------------------------------
@app.get("/class_config")
def class_config(_: User = Depends(get_current_user)):
    return CLASS_CONFIG


# ------------------------------
# Endpoint: Start a new session and attach class metadata
# ------------------------------
@app.post("/session_metadata")
def save_session_metadata(payload: SessionMetadataPayload, _: User = Depends(get_current_user)):
    session_filename = f"session_{datetime.now().strftime('%Y-%m-%d_%H-%M-%S_%f')}.csv"
    ensure_session_csv(session_filename, LOGS_DIR, SESSION_CSV_HEADER)
    write_active_session_filename(session_filename, LOGS_DIR)
    meta = _load_session_meta(session_filename)
    meta.update({
        "session": session_filename,
        "class_name": payload.class_name.strip(),
        "section": payload.section.strip() if payload.section and payload.section.strip() else None,
        "room": payload.room.strip() if payload.room and payload.room.strip() else None,
        "updated_at": datetime.utcnow().isoformat(),
    })
    _save_session_meta(session_filename, meta)
    return meta


# ------------------------------
# Endpoint: Start the session and launch live detection pipeline
# ------------------------------
@app.post("/session_start")
def start_session(payload: SessionMetadataPayload, _: User = Depends(get_current_user)):
    session_filename = f"session_{datetime.now().strftime('%Y-%m-%d_%H-%M-%S_%f')}.csv"
    ensure_session_csv(session_filename, LOGS_DIR, SESSION_CSV_HEADER)
    write_active_session_filename(session_filename, LOGS_DIR)
    meta = _load_session_meta(session_filename)
    meta.update({
        "session": session_filename,
        "class_name": payload.class_name.strip(),
        "section": payload.section.strip() if payload.section and payload.section.strip() else None,
        "room": payload.room.strip() if payload.room and payload.room.strip() else None,
        "updated_at": datetime.utcnow().isoformat(),
        "status": "Live",
    })
    _save_session_meta(session_filename, meta)
    pipeline = _start_pipeline_process(session_filename)
    try:
        asyncio.run(manager.broadcast({
            "type": "session_state",
            "status": "Live",
            "session": session_filename,
        }))
    except Exception:
        pass
    return {
        "session": session_filename,
        "meta": meta,
        "pipeline": pipeline,
    }


# ------------------------------
# Endpoint: Pause the active session without stopping the camera pipeline
# ------------------------------
@app.post("/session_pause")
def pause_session(_: User = Depends(get_current_user)):
    session_name, meta = _update_active_session_status("Paused")
    try:
        asyncio.run(manager.broadcast({
            "type": "session_state",
            "status": "Paused",
            "session": session_name,
        }))
    except Exception:
        pass
    return {
        "status": "paused",
        "session": session_name,
        "meta": meta,
    }


# ------------------------------
# Endpoint: Resume the active session
# ------------------------------
@app.post("/session_resume")
def resume_session(_: User = Depends(get_current_user)):
    session_name, meta = _update_active_session_status("Live")
    try:
        asyncio.run(manager.broadcast({
            "type": "session_state",
            "status": "Live",
            "session": session_name,
        }))
    except Exception:
        pass
    return {
        "status": "resumed",
        "session": session_name,
        "meta": meta,
    }


# ------------------------------
# Endpoint: End the active session and stop live detection pipeline
# ------------------------------
@app.post("/session_end")
def end_session(_: User = Depends(get_current_user)):
    global latest_teacher_state
    current_session = read_active_session_filename(LOGS_DIR)
    _stop_pipeline_process()
    latest_teacher_state = {}
    if current_session and os.path.exists(os.path.join(LOGS_DIR, os.path.basename(current_session))):
        meta = _load_session_meta(os.path.basename(current_session))
        meta.update({
            "session": os.path.basename(current_session),
            "status": "Ended",
            "updated_at": datetime.utcnow().isoformat(),
        })
        _save_session_meta(os.path.basename(current_session), meta)
    try:
        asyncio.run(manager.broadcast({
            "type": "session_state",
            "status": "Ended",
            "session": current_session,
        }))
    except Exception:
        pass
    return {"status": "ended", "session": current_session}


# ------------------------------
# Endpoint: Current session status
# ------------------------------
@app.get("/session_status")
def session_status(_: User = Depends(get_current_user)):
    current_session = read_active_session_filename(LOGS_DIR)
    if not current_session:
        return {
            "session": None,
            "status": "Offline",
            "pipeline_running": False,
        }

    session_name = os.path.basename(current_session)
    meta = _load_session_meta(session_name)
    status = str(meta.get("status") or ("Live" if _pipeline_is_running() else "Offline"))
    return {
        "session": session_name,
        "status": status,
        "class_name": meta.get("class_name"),
        "section": meta.get("section"),
        "room": meta.get("room"),
        "pipeline_running": _pipeline_is_running(),
        "updated_at": meta.get("updated_at"),
    }


# ------------------------------
# Endpoint: Report session list with metadata
# ------------------------------
@app.get("/report_sessions")
def report_sessions(_: User = Depends(get_current_user)):
    files = []
    for folder in SESSION_SEARCH_DIRS:
        files.extend(glob.glob(os.path.join(folder, "session_*.csv")))
    files = sorted(set(files), key=os.path.getctime, reverse=True)
    items = []

    for file_path in files:
        session = os.path.basename(file_path)
        if _session_is_deleted(session):
            continue
        df = _load_session_dataframe(file_path)
        meta = _load_best_session_meta(session)
        if not meta.get("class_name"):
            continue
        created_at = datetime.fromtimestamp(os.path.getctime(file_path))

        items.append({
            "session": session,
            "class_name": meta.get("class_name"),
            "section": meta.get("section") or "N/A",
            "room": meta.get("room") or "N/A",
            "created_at_ts": created_at.timestamp(),
            "date": created_at.strftime("%b %d, %I:%M %p"),
            "day": created_at.strftime("%a").upper(),
            "records": int(len(df)),
        })

    return {"sessions": items}


# ------------------------------
# Endpoint: Delete a session and its metadata
# ------------------------------
@app.delete("/report_session")
def delete_report_session(session: str = Query(...), _: User = Depends(get_current_user)):
    removed = []
    seen_paths = set()
    markers = _mark_session_deleted(session)

    def remove_with_retry(path: str, attempts: int = 25, delay: float = 0.12) -> bool:
        for _ in range(attempts):
            if not os.path.exists(path):
                return True
            try:
                os.remove(path)
                return True
            except PermissionError:
                time.sleep(delay)
        return not os.path.exists(path)

    for folder in SESSION_SEARCH_DIRS:
        csv_path = os.path.join(folder, session)
        if csv_path in seen_paths:
            continue
        seen_paths.add(csv_path)
        if os.path.exists(csv_path):
            if remove_with_retry(csv_path):
                if not os.path.exists(csv_path):
                    removed.append(csv_path)

        meta_path = _session_meta_path(session, folder)
        if meta_path in seen_paths:
            continue
        seen_paths.add(meta_path)
        if os.path.exists(meta_path):
            if remove_with_retry(meta_path):
                if not os.path.exists(meta_path):
                    removed.append(meta_path)

    if not removed and not markers:
        raise HTTPException(status_code=404, detail="Session not found")

    return {"deleted": removed, "soft_deleted": True, "markers": markers, "session": session}


# ------------------------------
# Endpoint: Class summary
# ------------------------------
@app.get("/class_summary")
def class_summary(session: str = Query(...), _: User = Depends(get_current_user)):
    if _session_is_deleted(session):
        return {"error": "Session deleted"}
    file_path = _resolve_session_file(session)
    if not file_path or not os.path.exists(file_path):
        return {"error": "Session not found"}

    df = _load_session_dataframe(file_path)

    if df.empty:
        return {
            "session": session,
            "class_engagement": 0.0,
            "emotion_distribution": {},
            "total_records": 0,
        }

    df["engagement"] = df["emotion"].apply(calculate_engagement)
    class_engagement = float(df["engagement"].mean()) if not df["engagement"].empty else 0.0
    if pd.isna(class_engagement):
        class_engagement = 0.0

    emotion_dist = df["emotion"].value_counts().to_dict()

    return {
        "session": session,
        "class_engagement": round(class_engagement, 3),
        "emotion_distribution": emotion_dist,
        "total_records": len(df)
    }


# ------------------------------
# Endpoint: Engagement timeline
# ------------------------------
@app.get("/timeline")
def engagement_timeline(session: str = Query(...), _: User = Depends(get_current_user)):
    if _session_is_deleted(session):
        return {"session": session, "timeline": []}
    file_path = _resolve_session_file(session)
    if not file_path or not os.path.exists(file_path):
        return {"error": "Session not found"}

    df = _load_session_dataframe(file_path)
    if df.empty:
        return {
            "session": session,
            "timeline": [],
        }

    df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
    df = df.dropna(subset=["timestamp"])
    if df.empty:
        return {
            "session": session,
            "timeline": [],
        }

    df["engagement"] = df["emotion"].apply(calculate_engagement)

    timeline = df.groupby("timestamp")["engagement"].mean().reset_index()
    timeline["timestamp"] = timeline["timestamp"].astype(str)

    return {
        "session": session,
        "timeline": timeline.to_dict(orient="records")
    }


# ------------------------------
# Endpoint: Claude engagement report
# ------------------------------
@app.get("/report")
def engagement_report(session: str = Query(...), _: User = Depends(get_current_user)):
    file_path = _resolve_session_file(session)
    if not file_path or not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Session not found")

    meta = _load_best_session_meta(session)
    df = _load_session_dataframe(file_path)
    if df.empty:
        return {
            "session": session,
            "class_name": meta.get("class_name") or "Unknown Class",
            "section": meta.get("section") or "",
            "room": meta.get("room") or "",
            "class_engagement": 0.0,
            "emotion_distribution": {},
            "summary": "No detections were recorded in this session yet.",
        }

    df["engagement"] = df["emotion"].apply(calculate_engagement)

    # Per-student summary
    student_rows = []
    for face_id, group in df.groupby("face_id"):
        counts = group["emotion"].value_counts().to_dict()
        eng = round(float(group["engagement"].mean()), 3)
        dominant = group["emotion"].mode()[0]
        student_rows.append(
            f"  Student {face_id}: engagement={eng}, dominant emotion={dominant}, "
            f"emotion counts={counts}"
        )

    # Class-level summary
    class_eng = round(float(df["engagement"].mean()), 3)
    emotion_dist = df["emotion"].value_counts().to_dict()
    duration_s = len(df["frame"].unique())

    stats_block = "\n".join([
        f"Session: {session}",
        f"Total detections: {len(df)}",
        f"Unique students tracked: {df['face_id'].nunique()}",
        f"Processed frames: {duration_s}",
        f"Class engagement score (0–1): {class_eng}",
        f"Class emotion distribution: {emotion_dist}",
        "Per-student breakdown:",
        *student_rows,
    ])

    prompt = (
        "You are an educational analytics assistant. "
        "Below is automated emotion-detection data collected during a classroom session. "
        "Write a concise, natural-language engagement summary for the teacher. "
        "Cover: overall class engagement, which students appeared most/least engaged, "
        "any notable emotional patterns, and one or two practical suggestions. "
        "Be factual, constructive, and under 200 words.\n\n"
        f"{stats_block}"
    )

    summary = ""
    try:
        client = anthropic.Anthropic()
        message = client.messages.create(
            model="claude-sonnet-4-6",
            max_tokens=400,
            messages=[{"role": "user", "content": prompt}],
        )
        summary = message.content[0].text
    except Exception as exc:
        top_emotions = sorted(emotion_dist.items(), key=lambda item: int(item[1] or 0), reverse=True)[:2]
        top_emotions_text = ", ".join(
            f"{name} ({count})" for name, count in top_emotions
        ) or "no dominant emotions"
        summary = (
            f"AI summary unavailable right now, so here is a local fallback: "
            f"this session recorded {len(df)} detections across {df['face_id'].nunique()} students. "
            f"Class engagement was {round(class_eng * 100)}%. "
            f"The most common emotions were {top_emotions_text}. "
            f"Claude could not generate a report because its API key is not configured."
        )

    return {
        "session": session,
        "class_name": meta.get("class_name") or "Unknown Class",
        "section": meta.get("section") or "",
        "room": meta.get("room") or "",
        "class_engagement": class_eng,
        "emotion_distribution": emotion_dist,
        "summary": summary,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("api_server:app", host="127.0.0.1", port=8000, reload=False)
