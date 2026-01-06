# How to Load the Extension in Chrome

## Step 1: Create Icon Files

You have two options:

### Option A: Use the Icon Generator (Recommended)
1. Open `create-icons.html` in your browser
2. Click each "Download" button to save the icon files
3. Move the downloaded files to the `icons/` folder:
   - `icon16.png` → `icons/icon16.png`
   - `icon48.png` → `icons/icon48.png`
   - `icon128.png` → `icons/icon128.png`

### Option B: Use Any PNG Images
- Create or find any PNG images with sizes 16x16, 48x48, and 128x128 pixels
- Name them `icon16.png`, `icon48.png`, and `icon128.png`
- Place them in the `icons/` folder

## Step 2: Verify Required Files

Make sure you have:
- ✅ `lib/jszip.min.js` (already downloaded)
- ✅ `icons/icon16.png`
- ✅ `icons/icon48.png`
- ✅ `icons/icon128.png`

## Step 3: Load Extension in Chrome

1. **Open Chrome Extensions Page**
   - Open Chrome browser
   - Navigate to `chrome://extensions/`
   - Or go to: Menu (⋮) → Extensions → Manage Extensions

2. **Enable Developer Mode**
   - Toggle the "Developer mode" switch in the top-right corner
   - It should turn blue/on

3. **Load the Extension**
   - Click the "Load unpacked" button
   - Navigate to and select the `Deployment Extension` folder
   - Click "Select Folder" (or "Open" on Mac)

4. **Verify Installation**
   - You should see "Salesforce Changeset Downloader" in your extensions list
   - Make sure it's enabled (toggle should be on)
   - Check for any error messages in red

## Step 4: Test the Extension

1. Navigate to a Salesforce org
2. Go to a changeset detail page (URL should contain `/changemgmt/outboundChangesetDetailPage`)
3. Look for the "Download ZIP" button in the page actions menu
4. Click it to test the download functionality

## Troubleshooting

### Extension won't load
- Check that all required files are present
- Look for error messages in the extensions page
- Check the browser console (F12) for errors

### Icons not showing
- Verify icon files are PNG format
- Check file names are exactly: `icon16.png`, `icon48.png`, `icon128.png`
- Ensure files are in the `icons/` folder

### JSZip errors
- Verify `lib/jszip.min.js` exists and is not the placeholder
- File should be about 97KB in size
- If it's still the placeholder, download from: https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js

### Button not appearing on Salesforce page
- Make sure you're on a changeset detail page
- Check browser console (F12) for errors
- Verify the extension is enabled
- Try refreshing the Salesforce page

## Next Steps

Once loaded, you can:
- Configure OAuth settings via the extension popup (click the extension icon)
- Test downloading changesets
- Check the browser console for verbose logging

