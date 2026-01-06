# Setup Instructions

## Required Files

Before using this extension, you need to add two things:

### 1. JSZip Library

Download JSZip v3.10.1 or later:

**Option A: Direct Download**
1. Visit: https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js
2. Save the file as `lib/jszip.min.js`

**Option B: Using npm**
```bash
npm install jszip
cp node_modules/jszip/dist/jszip.min.js lib/jszip.min.js
```

**Option C: Using curl (if available)**
```bash
curl -L -o lib/jszip.min.js https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js
```

### 2. Icon Files

Create three PNG icon files in the `icons/` directory:
- `icon16.png` (16x16 pixels)
- `icon48.png` (48x48 pixels)
- `icon128.png` (128x128 pixels)

You can:
- Use an online icon generator
- Create simple icons with any image editor
- Use placeholder images temporarily

See `ICONS_README.md` for more details.

## Verification

After adding the files, your directory structure should look like:

```
Deployment Extension/
├── lib/
│   └── jszip.min.js          ✓ Required
├── icons/
│   ├── icon16.png            ✓ Required
│   ├── icon48.png            ✓ Required
│   └── icon128.png           ✓ Required
├── background/
├── content/
├── popup/
├── utils/
├── styles/
└── manifest.json
```

## Loading the Extension

1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" (top right toggle)
3. Click "Load unpacked"
4. Select the `Deployment Extension` directory
5. The extension should load without errors

If you see errors about missing files, verify that JSZip and icons are in place.

