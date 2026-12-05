# Browse Drive button: service account setup

The project Overview's **Google Drive folder** card lets staff paste a folder link, or click
**Browse Drive…** to pick a folder inside TWF's projects folder. Browsing goes through one Google
**service account** (a robot Google account) that TWF shares its projects folder with. Staff don't sign
in to Google for it, so it works the same for Google and email + password users. Only admins can browse.

The pieces: the `drive-folders` Edge Function (`supabase/functions/drive-folders/`) holds the service
account's key as a Supabase secret and lists folders; the dashboard's folder dialog calls it. The key never
reaches the browser. The service account can only see what is shared with it, and only reads.

## 1. Turn on the Drive API
Google Cloud console, project **TWF Dashboard** (the one sign-in uses) > **APIs & Services > Library** >
**Google Drive API** > **Enable**.

## 2. Create the service account and its key
1. **IAM & Admin > Service accounts > Create service account**. Name `twf-drive`. Skip the optional
   role and user-access steps (it needs no project roles).
2. Open it, **Keys > Add key > Create new key > JSON**. A `.json` file downloads. Keep it private (it is a
   password). Never commit it.
3. Copy the service account's email (`twf-drive@<project>.iam.gserviceaccount.com`).

If key creation is refused with "Service account key creation is disabled", the Cloud project sits in an
organization that blocks keys. The organization admin can lift the
`iam.disableServiceAccountKeyCreation` policy for this project.

## 3. Share TWF's projects folder with it
In Google Drive, as someone who can share it (Lyn, or Jon as manager):
- a **folder**: right-click > **Share**, add the service account email as **Viewer**, untick "Notify people";
- a **shared drive**: **Manage members**, add it as **Viewer**.

If Drive refuses because the address is outside watershedfoundation.org, a Workspace admin allows sharing
outside the domain for that folder or drive (Admin console > Apps > Google Workspace > Drive and Docs >
Sharing settings), or adds the service account's address to the allowed list.

Copy the folder's ID from its address bar: `https://drive.google.com/drive/folders/<THIS PART>`.
For a shared drive, it is the ID in the drive's own address.

## 4. Add the two secrets in Supabase
Supabase dashboard > **Edge Functions > Secrets** (project `jhowpquqdmdjwviqnjll`):
- `GOOGLE_SERVICE_ACCOUNT`: open the `.json` key file in Notepad and paste the **whole** contents
- `DRIVE_ROOT_FOLDER_ID`: the folder (or shared drive) ID from step 3

## 5. Deploy the function, then the site
From twf-dash:
```powershell
npx -y supabase functions deploy drive-folders --project-ref jhowpquqdmdjwviqnjll
```
(Unlike `notify-signup`, this one keeps JWT checks on: only signed-in admins may call it.)
Then `.\deploy.ps1` to put the new Browse dialog live. No `.env.local` changes are needed.

## Saving map images (needs write access)
**Download PNG** on a project's Map tab also saves the image into the project folder's **Maps** sub-folder
(made if missing). For that, the service account must be a **Contributor** on the shared drive, not a
Viewer: shared drive > **Manage members** > change `twf-drive@…` to **Contributor**. Contributor can add
and edit files but can't delete or move them. With Viewer, the download still works and the page says
it couldn't save to Drive.

## Cover images
**Choose from Drive** on the Cover image card opens the project's own Drive folder and shows its images.
The picked image is copied (as a 1600px web image) into the private `project-covers` Storage bucket, so
the page doesn't depend on Drive to show it. This needs the migration
`supabase/migrations/20261205000000_project_covers.sql` (run it in the SQL Editor) and the latest
`drive-folders` function deployed.

## Checking it
Open any project, click **Browse Drive…**. You should see the projects folder's sub-folders. Open the
project's folder and click **Use this folder**, then **Save**. Errors show in the dialog:
- "not set up yet": a secret is missing (step 4).
- "Drive can't find that folder": the folder isn't shared with the service account, or the ID is wrong.
- "Google sign-in for the service account failed": the JSON was pasted incompletely.

## W-9s on People
A person's side panel on **People** has **Choose from Drive…** under Paperwork. It browses TWF's Drive from the
root (then remembers the last folder used on that computer) and lists every file, not just images. Picking one
saves only the Drive file's ID and name on the person (`people.w9_drive_file_id`, `w9_file_name`); the W-9 is
never copied. The link opens in Google Drive, so only people who can see that Drive folder can read it. This needs
the migration `supabase/migrations/20261205040000_people.sql` and the latest `drive-folders` function deployed.
