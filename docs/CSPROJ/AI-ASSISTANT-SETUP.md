# Ramsey AI event assistant setup

The mobile app calls the `ai-event-assistant` Supabase Edge Function. The function authenticates the signed-in student, reads only active approved events visible to that student, and sends bounded event data and recent chat messages to OpenRouter using DeepSeek. The OpenRouter key stays on the server.

Ramsey can answer questions about approved campus events and help find events. If the student explicitly asks to register for a clearly identified event, Ramsey offers a button that opens the app's existing registration review form. The student checks the details and confirms there; the AI function never creates a registration.

## Configure the model key

The OpenRouter key pasted into chat should be revoked and replaced because it has been exposed. Create a replacement key and set a spending limit in OpenRouter. Add the replacement to Supabase Edge Function secrets only:

```powershell
npx supabase@latest secrets set OPENROUTER_API_KEY="YOUR_ROTATED_KEY" OPENROUTER_MODEL="deepseek/deepseek-v4.1-flash-1017" --project-ref YOUR_PROJECT_REF
```

Do not add the OpenRouter key to the Expo app's `.env`, the APK, or source control. The app does not need the key.

## Deploy the function

In PowerShell, go to the folder containing this project's `config.toml`, then deploy:

```powershell
cd docs/CSPROJ/supabase
npx supabase@latest functions deploy ai-event-assistant --project-ref YOUR_PROJECT_REF
```

If the CLI prompts you to authenticate, run `npx supabase@latest login` and follow its browser prompt, then repeat the deploy command. The function is configured to require a valid Supabase user JWT.

## Privacy and scope

The function receives at most 12 recent chat messages, a bounded set of active event details, and only the profile fields used for event recommendations: school, program, and year level. It does not send the student's name, email, student number, or section to the model, and it does not fetch registration history, personal email, or personal calendar. Chat history is saved on the device per signed-in account (up to 50 messages); recent messages are also sent to OpenRouter when the student asks Ramsey something. Students can clear the saved conversation from the assistant screen.

The profile and chat context personalize event answers and recommendations; they do not train the model or give it persistent memory beyond the context sent with a request. Registration eligibility and the final write remain in the mobile app and Supabase policies. Ramsey must not invent event details, make official campus decisions, or act outside NotifiED event discovery and registration guidance.

OpenRouter usage is billed separately. Keep the provider key's spending limit within the project budget.
