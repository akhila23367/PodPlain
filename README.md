# PodPlain — YouTube Podcast Jargon Explainer

A Chrome Extension (Manifest V3) that sits in Chrome's **Side Panel** right beside your YouTube video, listens to the podcast transcript in real time, and explains heavy terminology and complex sentences in simple, easy-to-understand words.

## Features
- **Side-by-Side Panel**: Opens in Chrome's native Side Panel so it never blocks your YouTube player.
- **Automatic Transcript Sync**: Reads YouTube captions/transcripts synced to the video timestamp (works even when CC is turned off, with a live-CC fallback).
- **Auto-Detect Heavy Terminology**: Highlights technical terms, acronyms, and complex words and automatically explains them in plain English.
- **Click Any Word or Explain Full Sentence**: Click any word in the live transcript to get its simple meaning, or click **Explain Sentence** to translate the whole sentence into everyday words.
- **Works Out of the Box + Optional AI Mode**:
  - **Free Built-in Mode** (default): Uses Wikipedia & Free Dictionary APIs with no API key required.
  - **Google Gemini / OpenAI Mode** (optional in Settings): Explains both the heavy term and the full sentence meaning tailored to the podcast's context.

## How to Load in Chrome
1. Open Chrome and go to `chrome://extensions/`.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `podcast-jargon-explainer` folder.
4. Open any YouTube podcast video and click the **PodPlain** extension icon in your Chrome toolbar to open the Side Panel.

## How to Create the `.zip` File
In Windows File Explorer:
1. Right-click the `podcast-jargon-explainer` folder.
2. Choose **Compress to...** → **ZIP file** (or **Send to → Compressed (zipped) folder**).

Or in PowerShell from the parent folder:
```powershell
Compress-Archive -Path .\podcast-jargon-explainer\* -DestinationPath .\podcast-jargon-explainer.zip -Force
```
