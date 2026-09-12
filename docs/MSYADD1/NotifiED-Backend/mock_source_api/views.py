from django.http import JsonResponse

MOCK_POSTS = [
    {
        "source_type": "text",
        "organization_name": "APC-JISSA",
        "title": "Cybersecurity Workshop",
        "content": "Join us this September 20 at 2PM in APC Auditorium. Register before September 18.",
        "posted_at": "2026-09-10T09:00:00Z",
    },
    {
        "source_type": "text",
        "organization_name": "Rotaract Club",
        "title": "Community Outreach Day",
        "content": "Volunteers needed this Saturday for our community feeding program. Meet at the SAO office by 8AM.",
        "posted_at": "2026-09-09T14:30:00Z",
    },
    {
        "source_type": "text",
        "organization_name": "APC Band",
        "title": "Open Mic Night",
        "content": "Calling all musicians! Open mic night this Friday, 6PM at the Student Lounge. Sign-ups at the door.",
        "posted_at": "2026-09-08T11:00:00Z",
    },
    {
        "source_type": "text",
        "organization_name": "SOAR",
        "title": "Organization Fair 2026",
        "content": "The annual Organization Fair returns! Visit booths from all accredited student orgs on September 20, MPH1, 9AM-4PM.",
        "posted_at": "2026-09-07T08:00:00Z",
    },
    {
        "source_type": "text",
        "organization_name": "APC-ACES",
        "title": "Circuit Design Bootcamp",
        "content": "Free bootcamp on circuit design fundamentals, September 22, 1-4PM, Engineering Lab 3. Bring your laptop.",
        "posted_at": "2026-09-06T10:15:00Z",
    },
    {
        "source_type": "text",
        "organization_name": "PSYCH SOC",
        "title": "Mental Health Awareness Week",
        "content": "Join our series of talks and activities promoting mental health awareness, September 15-19, various venues.",
        "posted_at": "2026-09-05T13:45:00Z",
    },
]

def mock_posts(request):
    return JsonResponse(MOCK_POSTS, safe=False)