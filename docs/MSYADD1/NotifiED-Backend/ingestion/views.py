import requests
from django.conf import settings
from django.http import JsonResponse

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