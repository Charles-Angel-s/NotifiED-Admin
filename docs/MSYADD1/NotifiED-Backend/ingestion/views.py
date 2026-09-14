import json
import requests
import google.generativeai as genai
from django.conf import settings
from django.http import JsonResponse
from pydantic import BaseModel, ValidationError
from typing import Optional

MOCK_API_URL = "http://127.0.0.1:8000/mock/posts/"

def fetch_from_source(request):
    # Step 1: pull raw posts from the mock "other team" API
    response = requests.get(MOCK_API_URL)
    posts = response.json()

    inserted = []
    errors = []

    for post in posts:
        payload = {
            "source_type": post.get("source_type", "text"),
            "source_reference": post.get("organization_name"),
            "raw_text": f"{post.get('title', '')}\n{post.get('content', '')}",
            "processing_status": "pending",
        }

        # Step 2: insert into Supabase's source_content table via its REST API
        supabase_response = requests.post(
            f"{settings.SUPABASE_URL}/rest/v1/source_content",
            headers={
                "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
                "Content-Type": "application/json",
                "Prefer": "return=representation",
            },
            json=payload,
        )

        if supabase_response.status_code in (200, 201):
            inserted.append(supabase_response.json())
        else:
            errors.append({
                "post": post.get("title"),
                "status": supabase_response.status_code,
                "detail": supabase_response.text,
            })

    return JsonResponse({
        "inserted_count": len(inserted),
        "error_count": len(errors),
        "errors": errors,
    })


genai.configure(api_key=settings.GEMINI_API_KEY)

class InterpretedPost(BaseModel):
    type: str
    title: str
    description: Optional[str] = None
    organization_name: Optional[str] = None
    event_date: Optional[str] = None
    start_time: Optional[str] = None
    location: Optional[str] = None
    priority: Optional[str] = "medium"


PROMPT_TEMPLATE = """You are extracting structured data from a raw campus post.
Classify it as either "event" or "announcement", then extract fields.
Respond ONLY with valid JSON, no markdown, no explanation, matching this exact shape:
{{
  "type": "event" or "announcement",
  "title": "string",
  "description": "string or null",
  "organization_name": "string or null",
  "event_date": "YYYY-MM-DD or null",
  "start_time": "HH:MM or null",
  "location": "string or null",
  "priority": "low", "medium", or "high"
}}

Raw post:
{raw_text}
"""

def interpret_pending_content(request):
    model = genai.GenerativeModel('gemini-3.6-flash')

    headers = {
        "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }

    pending_response = requests.get(
        f"{settings.SUPABASE_URL}/rest/v1/source_content?processing_status=eq.pending",
        headers=headers,
    )
    pending_rows = pending_response.json()

    results = []

    for row in pending_rows:
        prompt = PROMPT_TEMPLATE.format(raw_text=row["raw_text"])
        gemini_response = model.generate_content(prompt)

        try:
            cleaned = gemini_response.text.strip().strip('```json').strip('```').strip()
            parsed_json = json.loads(cleaned)
            structured = InterpretedPost(**parsed_json)
        except (ValidationError, json.JSONDecodeError) as e:
            results.append({"source_content_id": row["source_content_id"], "error": str(e)})
            requests.patch(
                f"{settings.SUPABASE_URL}/rest/v1/source_content?source_content_id=eq.{row['source_content_id']}",
                headers=headers,
                json={"processing_status": "failed"},
            )
            continue

        table = "event" if structured.type == "event" else "announcement"
        payload = {
            "source_content_id": row["source_content_id"],
            "organization_name": structured.organization_name or row.get("source_reference"),
            "title": structured.title,
            "priority": structured.priority,
        }
        if table == "event":
            payload["description"] = structured.description
            payload["event_date"] = structured.event_date
            payload["start_time"] = structured.start_time
            payload["location"] = structured.location
        else:
            payload["content"] = structured.description

        insert_response = requests.post(
            f"{settings.SUPABASE_URL}/rest/v1/{table}",
            headers={**headers, "Prefer": "return=representation"},
            json=payload,
        )

        requests.patch(
            f"{settings.SUPABASE_URL}/rest/v1/source_content?source_content_id=eq.{row['source_content_id']}",
            headers=headers,
            json={"processing_status": "processed"},
        )

        results.append({"source_content_id": row["source_content_id"], "table": table, "status": insert_response.status_code})

    return JsonResponse({"processed_count": len(results), "results": results})