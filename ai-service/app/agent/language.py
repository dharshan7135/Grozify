import re
from typing import Literal

LanguageCode = Literal["en", "ta", "tanglish"]

TAMIL_UNICODE_RE = re.compile(r"[\u0B80-\u0BFF]")

TANGLISH_MARKERS = {
    "innaiku", "inniku", "indha", "andha", "evlo", "evalavu", "podu", "pannu",
    "pannungo", "sollu", "sollungo", "kaattu", "kaatu", "venum", "vendum",
    "illa", "iruku", "irukku", "porul", "sarakku", "kuraindha", "kammi",
    "neraya", "la", "ku", "oda", "nu", "panna", "eduthu", "kudu", "vaangu",
    "sales", "bill", "stock",
}

TANGLISH_STRONG_MARKERS = {
    "innaiku", "inniku", "indha", "andha", "evlo", "evalavu", "evvalavu",
    "podu", "pannu", "panna", "pannungo", "panra", "pandringa", "pannunga",
    "sollu", "sollungo", "sollunga", "kaattu", "kaatu", "venum", "vendum",
    "iruku", "irukku", "irukken", "irukinga", "porul", "sarakku",
    "kuraindha", "kammi", "eduthu", "dei", "unakku", "ellame", "theriyuma",
    "theriyum", "theriyadhu", "enna", "epdi", "eppadi", "mani", "ippo",
    "vanakkam", "puriyala", "engae", "aana", "kudu", "vaangu", "neenga",
}


def detect_language(text: str) -> LanguageCode:
    if not text or not text.strip():
        return "en"
    if TAMIL_UNICODE_RE.search(text):
        return "ta"
    tokens = set(re.findall(r"[a-zA-Z]+", text.lower()))
    if tokens & TANGLISH_STRONG_MARKERS:
        return "tanglish"
    # Check suffix patterns common in Tanglish (e.g. "product ku", "bill podu")
    if re.search(r"\b\w+\s+(ku|la|oda|nu)\b", text.lower()):
        return "tanglish"
    return "en"


def localize_reply(lang: LanguageCode, en: str, ta: str, tanglish: str | None = None) -> str:
    if lang == "ta":
        return ta
    if lang == "tanglish":
        return tanglish or en
    return en
