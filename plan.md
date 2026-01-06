# Salesforce Changeset Download Extension

## Overview

A Chrome extension that automatically detects when users are viewing Salesforce changeset pages and provides functionality to download all components from the changeset as a ZIP file. The extension will inject a download button into the Salesforce actions menu, use Tooling API for component retrieval, and create ZIP files following standard Salesforce metadata structure.

## Architecture

```mermaid
flowchart TD
    A[User visits Salesforce Changeset page] --> B[Content Script Detects Page]
    B --> C{Is Changeset Page?}
    C -->|Yes| D[Check Online Status]
    C -->|No| E[Do Nothing]
    D -->|Offline| F[Disable Download Button]
    D -->|Online| G[Inject Download Button in Actions Menu]
    G --> H[User Clicks Download]
    H --> I[Show Confirmation Dialog]
    I -->|Cancel| J[Abort]
    I -->|Confirm| K[Background Script Activated]
    K --> L{Check Auth Status}
    L -->|Check Cookies & Test API| M{Session Valid?}
    M -->|Yes| N[Use Session Cookies]
    M -->|No| O[OAuth Flow On-Demand]
    N --> P[Detect API Version]
    O --> P
    P --> Q[Query Changeset Components via Tooling API]
    Q --> R[Batch Download with Progress]
    R --> S{Component Download Success?}
    S -->|Failed| T[Log Error & Continue]
    S -->|Success| U[Add to ZIP]
    T --> V{More Components?}
    U --> V
    V -->|Yes| R
    V -->|No| W[Create ZIP with Standard Structure]
    W --> X[Generate Filename with Timestamp]
    X --> Y[Trigger Download]
    Y --> Z[Show Success + Failed Components Report]
```

## File Structure

```
Deployment Extension/
├── manifest.json                 # Extension manifest (v3)
├── plan.md                      # This plan document
├── README.md                    # User documentation
├── background/
│   └── background.js            # Service worker for API calls
├── content/
│   └── content.js               # Page detection and UI injection
├── popup/
│   ├── popup.html               # Extension popup UI (optional settings)
│   └── popup.js                 # Popup logic
├── utils/
│   ├── auth.js                  # Authentication handling (session + OAuth)
│   ├── api.js                   # Salesforce Tooling API interactions
│   ├── zip.js                   # ZIP file creation with JSZip
│   ├── logger.js                # Verbose logging utility
│   └── config.js                 # Configuration and constants
├── styles/
│   └── inject.css               # Styles for injected UI elements
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── lib/
    └── jszip.min.js             # JSZip library for ZIP creation
```

## Detailed Implementation Specifications

### 1. Manifest Configuration (`manifest.json`)

**Manifest V3 Requirements:**

- **Permissions:**
  - `activeTab` - Access current Salesforce tab
  - `storage` - Store auth tokens and settings
  - `downloads` - Trigger ZIP file downloads
  - `cookies` - Access Salesforce session cookies
  - `notifications` - Show progress and error notifications
  - `tabs` - Detect active tabs and URLs

- **Host Permissions:**
  - `https://*.salesforce.com/*`
  - `https://*.force.com/*`
  - `https://login.salesforce.com/*` (for OAuth)

- **Content Scripts:**
  - Match patterns: `https://*.salesforce.com/*`, `https://*.force.com/*`
  - Inject `content/content.js` and `styles/inject.css`
  - Run at `document_idle`

- **Background Service Worker:**
  - `background/background.js` as service worker
  - Persistent: false (event-driven)

- **Action:**
  - Default popup: `popup/popup.html` (optional settings)
  - Icons: 16x16, 48x48, 128x128

### 2. Content Script (`content/content.js`)

**Page Detection:**
- Detect changeset pages by URL pattern: `/changemgmt/outboundChangesetDetailPage`
- Parse changeset ID from URL parameters or DOM elements
- Support all changeset states (open, uploaded, deployed)
- Work on all org types (Production, Sandbox, Developer)

**UI Injection:**
- Locate Salesforce actions menu on the page
- Inject download button into actions menu (distinct but professional style)
- Button should show: "Download ZIP" with download icon
- Monitor online/offline status and disable button when offline
- Each tab works independently (multiple changesets can download simultaneously)

**Button States:**
- **Normal:** "Download ZIP" with icon
- **Loading:** Spinner + "Downloading..." text
- **Disabled:** Grayed out when offline or during download

**User Interaction:**
- On click, show confirmation dialog before starting download
- Dialog should show changeset name and estimated component count
- Send message to background script to initiate download

**Communication:**
- Use `chrome.runtime.sendMessage` to communicate with background script
- Listen for progress updates and update button state accordingly

### 3. Background Script (`background/background.js`)

**Main Responsibilities:**
- Coordinate all download operations
- Handle messages from content script
- Manage authentication state
- Orchestrate component downloads
- Create ZIP files and trigger downloads

**Message Handling:**
- Listen for `download-changeset` messages from content script
- Extract changeset ID, org URL, and session info from message
- Initialize download process

**Download Orchestration:**
- Query changeset components via Tooling API
- Batch download components (handle rate limits)
- Track progress and send updates to content script
- Collect failed components for reporting
- Create ZIP file with standard Salesforce structure
- Generate filename: `{changesetName}_{YYYY-MM-DD_HH-MM-SS}.zip`
- Trigger download via `chrome.downloads.download()`

**Progress Updates:**
- Send progress messages to content script (for button state)
- Show Chrome notifications for major milestones
- Log all operations verbosely

### 4. Authentication (`utils/auth.js`)

**Session Detection (Primary Method):**
- Check for `sid` cookie on Salesforce domain
- Make test API call to `/services/data/` to verify session validity
- Extract session ID and server URL from cookies
- Return authentication headers for API calls

**OAuth Fallback (On-Demand):**
- Trigger OAuth flow only when session is invalid/unavailable
- Prompt user for OAuth client ID/secret when needed
- Use OAuth 2.0 Web Server Flow
- Store refresh token securely in `chrome.storage.local`
- Handle token refresh automatically

**Session Validation:**
- Validate session before each API call
- Handle session expiration gracefully
- Retry with OAuth if session expires during download

**Storage:**
- Store OAuth tokens in `chrome.storage.local` (encrypted)
- Never store credentials in plain text
- Clear tokens on extension uninstall

### 5. Salesforce API Integration (`utils/api.js`)

**API Version Detection:**
- Query `/services/data/` to get available API versions
- Use latest available version automatically
- Fallback to known stable version if detection fails

**Tooling API Usage:**
- **Query Changeset Details:**
  - `GET /services/data/v{version}/tooling/sobjects/OutboundChangeSet/{changesetId}`
  
- **Query Changeset Members:**
  - `SOQL: SELECT Id, MemberName, MemberType, MemberId FROM OutboundChangeSetMember WHERE ChangeSetId = '{changesetId}'`
  
- **Get Component Metadata:**
  - Use Metadata API retrieve or Tooling API queries based on component type
  - Handle different component types appropriately

**Rate Limiting Handling:**
- Implement exponential backoff for rate limit errors
- Batch requests to minimize API calls
- Pause and notify user if rate limits are hit
- Retry failed requests automatically

**Component Download:**
- Download full metadata structure for each component
- Include all component types (Apex, Visualforce, Custom Objects, Profiles, etc.)
- Smart detection: download source code and metadata files
- Skip only non-downloadable items (with logging)

**Error Handling:**
- Catch and log all API errors
- Continue downloading other components if one fails
- Report failed components at the end
- Handle network errors, authentication errors, and API errors separately

### 6. ZIP File Creation (`utils/zip.js`)

**ZIP Structure:**
- Follow standard Salesforce metadata structure:
  ```
  {changesetName}_{timestamp}.zip
  └── force-app/
      └── main/
          └── default/
              ├── classes/
              ├── triggers/
              ├── pages/
              ├── components/
              ├── objects/
              ├── layouts/
              ├── staticresources/
              ├── profiles/
              └── package.xml
  ```

**ZIP Creation Process:**
- Use JSZip library for ZIP creation
- Standard compression level (balanced)
- Organize files by component type in appropriate folders
- Include `package.xml` manifest file with all components
- Preserve Salesforce metadata XML structure

**File Naming:**
- Use component names from Salesforce
- Maintain proper file extensions (.cls, .trigger, .page, etc.)
- Handle special characters in filenames

**Progress Tracking:**
- Update progress as each component is added to ZIP
- Estimate ZIP size and report to user

### 7. UI Styling (`styles/inject.css`)

**Button Styling:**
- Distinct but professional style (stands out from Salesforce UI)
- Match Salesforce color scheme but with unique styling
- Include download icon
- Responsive hover and active states
- Loading spinner animation

**Confirmation Dialog:**
- Modal overlay matching Salesforce design
- Show changeset name, component count, estimated size
- Clear "Confirm" and "Cancel" buttons

**Progress Indicators:**
- Button state changes (spinner + text)
- Optional: Progress bar in confirmation dialog if kept open

**Error Messages:**
- Toast notifications on page (Salesforce-style)
- Chrome system notifications for critical errors
- Error modal for detailed error information

### 8. Logging (`utils/logger.js`)

**Verbose Logging:**
- Log all operations: API calls, downloads, ZIP creation, errors
- Include timestamps and operation context
- Log to `console` for debugging
- Optionally store logs in `chrome.storage` for troubleshooting

**Log Levels:**
- INFO: Normal operations
- WARN: Recoverable errors
- ERROR: Critical failures
- DEBUG: Detailed debugging information

### 9. Error Handling

**Error Types:**
- **Network Errors:** Retry with exponential backoff
- **Authentication Errors:** Trigger OAuth flow or show error
- **API Errors:** Log and continue with other components
- **Rate Limit Errors:** Pause, notify user, retry after delay
- **Component Download Errors:** Log, skip, report at end

**Error Communication:**
- Toast notifications on page (non-blocking)
- Chrome system notifications (for background errors)
- Error modal for user action required
- Console logging for debugging

**Failed Components Report:**
- After download completes, show summary
- List all failed components with error reasons
- Allow user to retry failed components

### 10. Edge Cases & Special Handling

**Large Changesets:**
- Batch download with progress updates
- Show progress percentage
- Handle memory constraints for large ZIP files

**Multiple Tabs:**
- Each tab operates independently
- No interference between concurrent downloads

**Offline Detection:**
- Monitor `navigator.onLine` status
- Disable download button when offline
- Re-enable when connection restored

**Component Types:**
- Include all component types (Profiles, Permission Sets, etc.)
- Handle special metadata structures
- Download full metadata for each component

**Changeset States:**
- Support all states (open, uploaded, deployed)
- Query components regardless of state

## Dependencies

- **JSZip** (v3.10.1 or later): For creating ZIP files in the browser
  - Include as `lib/jszip.min.js` in extension
- **Chrome APIs:**
  - `chrome.downloads` - Trigger file downloads
  - `chrome.cookies` - Access session cookies
  - `chrome.storage` - Store settings and tokens
  - `chrome.tabs` - Detect active tabs
  - `chrome.runtime` - Message passing
  - `chrome.notifications` - Show progress/errors

## Testing Strategy

1. **Org Types:** Test on Production, Sandbox, and Developer orgs
2. **Changeset Sizes:** Test with small (1-5), medium (10-50), and large (100+) components
3. **Component Types:** Test all major component types
4. **Authentication:** Test session-based and OAuth flows
5. **Error Scenarios:** Test network failures, API errors, rate limits
6. **Concurrent Downloads:** Test multiple tabs downloading simultaneously
7. **Offline Handling:** Test offline detection and button disabling
8. **ZIP Verification:** Verify ZIP structure and file integrity

## Security Considerations

- Never store credentials in plain text
- Use `chrome.storage.local` for sensitive data (OAuth tokens)
- Validate all API responses
- Handle CORS and CSP restrictions properly
- Request minimal necessary permissions
- Sanitize all user inputs
- Use HTTPS for all API calls

## User Experience Features

- **Confirmation Dialog:** Always confirm before download starts
- **Progress Feedback:** Button state + optional notifications
- **Error Reporting:** Comprehensive error messages and failed component reports
- **Offline Handling:** Disable button when offline
- **Independent Tabs:** Each changeset page works independently
- **Standard Structure:** ZIP files follow Salesforce metadata conventions
- **Timestamped Files:** Easy to identify download time from filename

## Implementation Status

All planned features have been implemented:

✅ Project structure created
✅ Manifest configuration (Manifest V3)
✅ Logger utility with verbose logging
✅ Configuration utility
✅ Content script with page detection and UI injection
✅ Authentication handler (session + OAuth)
✅ Salesforce API integration with Tooling API
✅ ZIP creation utility with standard structure
✅ Background service worker
✅ UI styling (CSS)
✅ Error handling throughout
✅ Popup UI for settings
✅ Documentation (README, SETUP guide)

## Next Steps for User

1. Download JSZip library to `lib/jszip.min.js`
2. Create icon files (`icon16.png`, `icon48.png`, `icon128.png`) in `icons/` directory
3. Load extension in Chrome via `chrome://extensions/`
4. Test on Salesforce changeset pages

See `SETUP.md` for detailed setup instructions.

