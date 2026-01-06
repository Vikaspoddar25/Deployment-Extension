# Salesforce Changeset Download Extension

A Chrome extension that automatically detects Salesforce changeset pages and allows users to download all components as a ZIP file.

## Features

- **Auto-detection**: Automatically detects when you're viewing a Salesforce changeset page
- **One-click download**: Download all components from a changeset as a ZIP file
- **Standard structure**: ZIP files follow Salesforce metadata conventions
- **Session-based auth**: Uses your existing Salesforce session (OAuth fallback available)
- **Progress tracking**: Real-time progress updates during download
- **Error handling**: Comprehensive error reporting with failed component details

## Installation

### Prerequisites

1. **Download JSZip Library**:
   - Download JSZip v3.10.1 or later from: https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js
   - Place the file in the `lib/` directory as `jszip.min.js`
   - Or use npm: `npm install jszip` then copy `node_modules/jszip/dist/jszip.min.js` to `lib/jszip.min.js`

2. **Create Icon Files**:
   - Create three PNG icon files: `icon16.png`, `icon48.png`, and `icon128.png`
   - Place them in the `icons/` directory
   - See `ICONS_README.md` for details

### Setup Steps

1. Clone or download this repository
2. Complete the prerequisites above (JSZip and icons)
3. Open Chrome and navigate to `chrome://extensions/`
4. Enable "Developer mode" (toggle in top right)
5. Click "Load unpacked" and select this directory
6. The extension is now installed and ready to use

## Usage

1. Navigate to any Salesforce changeset detail page
2. Look for the "Download ZIP" button in the actions menu
3. Click the button and confirm the download
4. The extension will download all components as a ZIP file with timestamp

## Requirements

- Chrome browser (Manifest V3 compatible)
- Active Salesforce session or OAuth credentials
- Internet connection

## Permissions

This extension requires the following permissions:
- Access to Salesforce domains (to detect changeset pages)
- Download files (to save ZIP files)
- Access cookies (to use your Salesforce session)
- Storage (to save OAuth tokens securely)

## Support

For issues or feature requests, please open an issue in the repository.

