"""
Microsoft Azure AI Speech Service integration for RehabIQ Backend.
Provides secure Text-to-Speech (TTS), Speech-to-Text (STT), and audio caching.
Credentials are read strictly from backend environment variables and NEVER exposed to clients.
"""

import base64
import hashlib
import os
from pathlib import Path
from typing import Dict, Optional, Tuple

import httpx

AZURE_SPEECH_KEY = os.getenv("AZURE_SPEECH_KEY", "").strip()
AZURE_SPEECH_REGION = os.getenv("AZURE_SPEECH_REGION", "eastus").strip()
AZURE_SPEECH_ENDPOINT = os.getenv("AZURE_SPEECH_ENDPOINT", "").strip()

# Verified Neural Voices supported by Microsoft Azure AI Speech
AZURE_VOICES = {
    "ur": {
        "female": "ur-PK-UzmaNeural",
        "male": "ur-PK-AsadNeural",
        "default": "ur-PK-UzmaNeural",
        "locale": "ur-PK",
    },
    "en": {
        "female": "en-US-JennyNeural",
        "male": "en-US-GuyNeural",
        "default": "en-US-JennyNeural",
        "locale": "en-US",
    },
}

CACHE_DIR = Path(__file__).resolve().parent.parent / "audio_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)


def has_azure_speech_credentials() -> bool:
    """Checks whether Azure Speech subscription credentials are validly configured."""
    key = os.getenv("AZURE_SPEECH_KEY", AZURE_SPEECH_KEY).strip()
    region = os.getenv("AZURE_SPEECH_REGION", AZURE_SPEECH_REGION).strip()
    return bool(key and len(key) >= 16 and region)


def get_default_voice_name(language: str = "en") -> str:
    lang = "ur" if language == "ur" else "en"
    return AZURE_VOICES[lang]["default"]


def build_ssml_payload(
    text: str,
    language: str = "en",
    voice_name: Optional[str] = None,
    rate: Optional[str] = None,
    pitch: Optional[str] = None,
) -> Tuple[str, str]:
    """Generates standard SSML XML payload for Azure Neural TTS."""
    lang = "ur" if language == "ur" else "en"
    voice = voice_name or AZURE_VOICES[lang]["default"]
    xml_lang = AZURE_VOICES[lang]["locale"]

    # Escape XML entities
    escaped = (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&apos;")
    )

    prosody_attrs = []
    if rate:
        prosody_attrs.append(f"rate='{rate}'")
    if pitch:
        prosody_attrs.append(f"pitch='{pitch}'")

    if prosody_attrs:
        inner = f"<prosody {' '.join(prosody_attrs)}>{escaped}</prosody>"
    else:
        inner = escaped

    ssml = (
        f"<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' "
        f"xml:lang='{xml_lang}'>"
        f"<voice xml:lang='{xml_lang}' name='{voice}'>"
        f"{inner}"
        f"</voice></speak>"
    )
    return ssml, voice


def _get_cache_path(text: str, voice: str, rate: Optional[str], pitch: Optional[str]) -> Path:
    key_str = f"{text}|{voice}|{rate or ''}|{pitch or ''}"
    hash_digest = hashlib.sha256(key_str.encode("utf-8")).hexdigest()
    return CACHE_DIR / f"{hash_digest}.mp3"


async def synthesize_speech_azure(
    text: str,
    language: str = "en",
    voice_name: Optional[str] = None,
    rate: Optional[str] = None,
    pitch: Optional[str] = None,
) -> Dict[str, any]:
    """
    Synthesizes speech using Microsoft Azure AI Speech Neural TTS.
    Caches audio to reduce Azure latency and API usage.
    Falls back gracefully when Azure credentials are not set.
    """
    clean_text = text.strip()
    if not clean_text:
        return {
            "spoken": False,
            "mode": "empty-text",
            "language": language,
            "voice_name": voice_name or get_default_voice_name(language),
            "text": "",
            "message": "Empty text provided for synthesis.",
        }

    ssml, voice = build_ssml_payload(clean_text, language, voice_name, rate, pitch)
    cache_path = _get_cache_path(clean_text, voice, rate, pitch)

    # 1. Return from disk cache if already synthesized
    if cache_path.exists():
        try:
            audio_bytes = cache_path.read_bytes()
            b64_data = base64.b64encode(audio_bytes).decode("ascii")
            return {
                "spoken": True,
                "mode": "azure-tts-cached",
                "language": language,
                "voice_name": voice,
                "text": clean_text,
                "audio_base64": b64_data,
                "audio_format": "audio/mpeg",
                "cached": True,
            }
        except Exception:
            pass

    # 2. Check credentials
    key = os.getenv("AZURE_SPEECH_KEY", AZURE_SPEECH_KEY).strip()
    region = os.getenv("AZURE_SPEECH_REGION", AZURE_SPEECH_REGION).strip()
    endpoint = os.getenv("AZURE_SPEECH_ENDPOINT", AZURE_SPEECH_ENDPOINT).strip()

    if not key or not region:
        return {
            "spoken": False,
            "mode": "fallback-no-credentials",
            "language": language,
            "voice_name": voice,
            "text": clean_text,
            "cached": False,
            "message": (
                "Azure Speech credentials (AZURE_SPEECH_KEY / AZURE_SPEECH_REGION) "
                "are not configured. Providing structured text fallback."
            ),
        }

    tts_url = endpoint or f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
    headers = {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-16khz-128kbitrate-mono-mp3",
        "User-Agent": "RehabIQ-Backend/1.1.0",
    }

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(tts_url, headers=headers, content=ssml.encode("utf-8"))

            if resp.status_code == 200 and resp.content:
                # Save to cache
                try:
                    cache_path.write_bytes(resp.content)
                except Exception:
                    pass

                b64_data = base64.b64encode(resp.content).decode("ascii")
                return {
                    "spoken": True,
                    "mode": "azure-tts",
                    "language": language,
                    "voice_name": voice,
                    "text": clean_text,
                    "audio_base64": b64_data,
                    "audio_format": "audio/mpeg",
                    "cached": False,
                }
            else:
                return {
                    "spoken": False,
                    "mode": "azure-tts-error",
                    "language": language,
                    "voice_name": voice,
                    "text": clean_text,
                    "cached": False,
                    "message": f"Azure TTS responded with status {resp.status_code}.",
                }
    except Exception as exc:
        return {
            "spoken": False,
            "mode": "azure-tts-network-error",
            "language": language,
            "voice_name": voice,
            "text": clean_text,
            "cached": False,
            "message": f"Azure TTS network communication failed: {type(exc).__name__}",
        }


async def transcribe_audio_azure(
    audio_base64: str,
    language: str = "en",
    audio_format: str = "audio/wav",
) -> Dict[str, any]:
    """
    Transcribes patient audio using Microsoft Azure AI Speech-to-Text.
    Supports English ('en' / 'en-US') and Pakistani Urdu ('ur' / 'ur-PK').
    """
    key = os.getenv("AZURE_SPEECH_KEY", AZURE_SPEECH_KEY).strip()
    region = os.getenv("AZURE_SPEECH_REGION", AZURE_SPEECH_REGION).strip()
    endpoint = os.getenv("AZURE_SPEECH_ENDPOINT", AZURE_SPEECH_ENDPOINT).strip()

    lang = "ur" if language == "ur" else "en"
    locale = AZURE_VOICES[lang]["locale"]

    if not key or not region:
        return {
            "transcribed": False,
            "mode": "stt-fallback-no-credentials",
            "text": "",
            "language": language,
            "message": "Azure Speech credentials not configured for transcription.",
        }

    try:
        audio_bytes = base64.b64decode(audio_base64)
    except Exception:
        return {
            "transcribed": False,
            "mode": "invalid-audio-base64",
            "text": "",
            "language": language,
            "message": "Invalid base64 audio payload provided.",
        }

    stt_url = (
        endpoint
        or f"https://{region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1"
    )
    stt_url = f"{stt_url}?language={locale}&format=detailed"

    content_type = "audio/wav; codecs=audio/pcm; samplerate=16000"
    if "mpeg" in audio_format or "mp3" in audio_format:
        content_type = "audio/mp3"

    headers = {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": content_type,
        "Accept": "application/json",
        "User-Agent": "RehabIQ-Backend/1.1.0",
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(stt_url, headers=headers, content=audio_bytes)
            if resp.status_code == 200:
                data = resp.json()
                status = data.get("RecognitionStatus", "")
                if status == "Success":
                    display_text = data.get("DisplayText", "")
                    return {
                        "transcribed": True,
                        "mode": "azure-stt",
                        "text": display_text,
                        "language": language,
                        "confidence": 0.95,
                    }
                else:
                    return {
                        "transcribed": False,
                        "mode": "azure-stt-no-match",
                        "text": "",
                        "language": language,
                        "message": f"Speech not recognized ({status}).",
                    }
            else:
                return {
                    "transcribed": False,
                    "mode": "azure-stt-error",
                    "text": "",
                    "language": language,
                    "message": f"Azure STT returned status code {resp.status_code}.",
                }
    except Exception as exc:
        return {
            "transcribed": False,
            "mode": "azure-stt-network-error",
            "text": "",
            "language": language,
            "message": f"Azure STT network error: {type(exc).__name__}",
        }
