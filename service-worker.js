/**
 * Background service worker for coordinating downloads
 * Uses components scraped from page instead of deprecated API
 */

// Load all dependencies via importScripts (paths from extension root)
try {
  importScripts('lib/jszip.min.js');
  importScripts('utils/config.js');
  importScripts('utils/logger.js');
  importScripts('utils/auth.js');
  importScripts('utils/api.js');
  importScripts('utils/zip.js');
} catch (e) {
  console.error('Failed to load scripts:', e);
}

// Track active downloads
const activeDownloads = new Map();

/**
 * Generate timestamped filename
 */
function generateFilename(changesetName) {
  const now = new Date();
  const timestamp = now.toISOString()
    .replace(/[:.]/g, '-')
    .slice(0, -5)
    .replace('T', '_');
  
  const sanitizedName = (changesetName || 'Changeset')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .substring(0, 50);
  
  return `${sanitizedName}_${timestamp}.zip`;
}

/**
 * Show system notification (visible even if user is on another tab)
 */
function showNotification(title, message) {
  try {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
    });
  } catch (e) {
    logger.debug('Could not show notification', e);
  }
}

/**
 * Send message to content script
 */
async function sendMessageToTab(tabId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    // Tab may have closed
  }
}

/**
 * Extract clean error message from API response
 */
function extractErrorMessage(error) {
  if (!error) return 'Unknown error occurred';
  
  // If it's a string, try to parse JSON
  if (typeof error === 'string') {
    try {
      const parsed = JSON.parse(error);
      if (Array.isArray(parsed) && parsed[0]?.message) {
        return parsed[0].message;
      }
      if (parsed.message) {
        return parsed.message;
      }
    } catch {
      // Not JSON, return as-is
      return error;
    }
  }
  
  // If it's an object
  if (typeof error === 'object') {
    if (error.message) return error.message;
    if (Array.isArray(error) && error[0]?.message) return error[0].message;
  }
  
  return String(error);
}

/**
 * Download via Metadata API retrieve (single call, then poll for ZIP)
 * Returns { used: true } on success; { used: false } to trigger Tooling API fallback.
 */
async function downloadViaMetadataRetrieve(components, changesetName, url, tabId) {
  try {
    const sessionInfo = await authHandler.getAuthenticatedSession(url, tabId);
    if (!sessionInfo?.authenticated) {
      return { used: false };
    }

    const serverUrl = sessionInfo.serverUrl || new URL(url).origin;
    const packageTypes = salesforceAPI.buildPackageTypesFromComponents(components);
    if (!packageTypes || packageTypes.length === 0) {
      logger.debug('No package types from components, skip Metadata API');
      return { used: false };
    }

    await salesforceAPI.detectAPIVersion(serverUrl, sessionInfo);

    let retrieveId;
    try {
      const result = await salesforceAPI.retrieve(packageTypes, serverUrl, sessionInfo);
      retrieveId = result.id;
    } catch (e) {
      logger.debug('Metadata API retrieve failed, will fallback', e.message || e);
      return { used: false };
    }

    const pollIntervalMs = CONFIG.API.POLL_INTERVAL_MS;
    const maxWaitMs = CONFIG.API.MAX_POLL_WAIT_MS;
    const start = Date.now();

    await sendMessageToTab(tabId, {
      action: 'download-progress',
      completed: 0,
      total: components.length,
      current: 'Retrieving metadata from Salesforce...',
    });

    while (Date.now() - start < maxWaitMs) {
      await new Promise(r => setTimeout(r, pollIntervalMs));

      let status;
      try {
        status = await salesforceAPI.checkRetrieveStatus(retrieveId, serverUrl, sessionInfo);
      } catch (e) {
        logger.debug('checkRetrieveStatus failed', e.message || e);
        return { used: false };
      }

      if (!status.done) {
        continue;
      }

      if (status.success && status.zipFile) {
        const binary = atob(status.zipFile);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const zipBlob = new Blob([bytes], { type: 'application/zip' });
        const filename = generateFilename(changesetName);
        const arrayBuffer = await zipBlob.arrayBuffer();
        const base64 = btoa(
          new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
        );
        const dataUrl = `data:application/zip;base64,${base64}`;

        await chrome.downloads.download({
          url: dataUrl,
          filename: filename,
          saveAs: false,
        });

        await sendMessageToTab(tabId, {
          action: 'download-complete',
          filename,
          success: components.length,
          failed: [],
        });
        return { used: true };
      }

      logger.debug('Retrieve completed but failed or no zip', status);
      return { used: false };
    }

    logger.debug('Metadata retrieve timed out');
    return { used: false };
  } catch (e) {
    logger.debug('downloadViaMetadataRetrieve error, fallback', e.message || e);
    return { used: false };
  }
}

/**
 * Fetch a single component with retry logic
 */
async function fetchComponentWithRetry(component, serverUrl, sessionInfo, maxRetries = CONFIG.API.MAX_RETRIES) {
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const componentData = await salesforceAPI.getComponentBody(
        component.type,
        component.apiName || component.name,
        serverUrl,
        sessionInfo
      );
      return componentData;
    } catch (apiError) {
      lastError = apiError;
      if (attempt < maxRetries) {
        const delay = CONFIG.API.RETRY_DELAY * Math.pow(2, attempt);
        logger.debug('Retrying component fetch', { name: component.name, attempt: attempt + 1, delay });
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }
  logger.debug('API fetch failed after retries', { name: component.name, type: component.type, error: lastError?.message });
  return { content: null, metadata: null };
}

/**
 * Fallback: download components via Tooling API with concurrency and cancellation
 */
async function downloadViaToolingAPI(components, changesetName, url, tabId, downloadId) {
  zipCreator.reset();
  await zipCreator.createZip();

  let sessionInfo = null;
  try {
    sessionInfo = await authHandler.getAuthenticatedSession(url, tabId);
  } catch (e) {
    logger.debug('Could not get session, will create metadata-only ZIP');
  }

  const serverUrl = sessionInfo?.serverUrl || new URL(url).origin;
  const failed = [];
  let completed = 0;
  const concurrency = CONFIG.API.CONCURRENT_DOWNLOADS;

  // Process components in parallel batches
  for (let i = 0; i < components.length; i += concurrency) {
    // Check for cancellation
    const download = activeDownloads.get(downloadId);
    if (download?.cancelled) {
      logger.info('Download cancelled by user', { downloadId });
      zipCreator.reset();
      await sendMessageToTab(tabId, { action: 'download-cancelled' });
      return { success: false, cancelled: true };
    }

    const batch = components.slice(i, i + concurrency);
    const results = await Promise.allSettled(batch.map(async (component) => {
      let content = null;
      let metadata = null;
      let bundleFiles = null;
      let isBundle = false;

      if (sessionInfo?.authenticated) {
        const componentData = await fetchComponentWithRetry(component, serverUrl, sessionInfo);
        content = componentData.content;
        metadata = componentData.metadata;
        bundleFiles = componentData.bundleFiles;
        isBundle = componentData.isBundle || false;
      }

      await zipCreator.addComponent({
        name: component.apiName || component.name,
        type: component.type,
        content: content || (isBundle ? null : `// ${component.type}: ${component.name}\n// Content not available - please retrieve via Salesforce IDE`),
        metadata: metadata,
        bundleFiles: bundleFiles,
        isBundle: isBundle,
      });

      return component;
    }));

    // Track results
    for (let j = 0; j < results.length; j++) {
      completed++;
      if (results[j].status === 'rejected') {
        failed.push({ component: batch[j], error: extractErrorMessage(results[j].reason) });
      }
    }

    await sendMessageToTab(tabId, {
      action: 'download-progress',
      completed,
      total: components.length,
      current: batch[batch.length - 1]?.name || '',
    });
  }

  const zipBlob = await zipCreator.generateBlob();
  const filename = generateFilename(changesetName);
  const arrayBuffer = await zipBlob.arrayBuffer();
  const base64 = btoa(
    new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
  );
  const dataUrl = `data:application/zip;base64,${base64}`;

  await chrome.downloads.download({
    url: dataUrl,
    filename: filename,
    saveAs: false,
  });

  zipCreator.reset();

  await sendMessageToTab(tabId, {
    action: 'download-complete',
    filename,
    success: components.length - failed.length,
    failed,
  });

  return { success: true, filename };
}

/**
 * Handle download changeset request
 * Tries Metadata API retrieve first; falls back to Tooling API per-component download.
 */
async function handleDownloadChangeset(message, sender) {
  const { changesetId, changesetName, changesetType, components, url } = message;
  const tabId = sender.tab?.id;

  logger.info('Download request received', { changesetId, changesetName, componentCount: components?.length });

  if (!components || components.length === 0) {
    return { error: 'No components found in changeset' };
  }

  const downloadId = `${tabId}_${Date.now()}`;
  activeDownloads.set(downloadId, { tabId, changesetId, startTime: Date.now() });

  try {
    const metadataResult = await downloadViaMetadataRetrieve(components, changesetName, url, tabId);
    if (metadataResult.used) {
      activeDownloads.delete(downloadId);
      showNotification('Download Complete', `${changesetName || 'Changeset'} downloaded successfully (${components.length} components).`);
      return { success: true, method: 'metadata-api' };
    }

    const fallbackResult = await downloadViaToolingAPI(components, changesetName, url, tabId, downloadId);
    activeDownloads.delete(downloadId);
    if (fallbackResult.success) {
      showNotification('Download Complete', `${changesetName || 'Changeset'} downloaded successfully.`);
    }
    return { success: true, method: 'tooling-api', filename: fallbackResult.filename };
  } catch (error) {
    const errorMsg = extractErrorMessage(error);
    logger.error('Download failed', error);

    showNotification('Download Failed', errorMsg);
    await sendMessageToTab(tabId, {
      action: 'download-error',
      error: errorMsg,
    });

    activeDownloads.delete(downloadId);
    zipCreator.reset();
    return { error: errorMsg };
  }
}

/**
 * Get current session info for popup
 */
async function getSessionInfo() {
  try {
    // Get active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url) {
      return { authenticated: false };
    }

    const isSalesforce = tab.url.includes('salesforce.com') || tab.url.includes('force.com');
    if (!isSalesforce) {
      return { authenticated: false, reason: 'Not on Salesforce' };
    }

    const sessionInfo = await authHandler.getAuthenticatedSession(tab.url, tab.id);
    
    if (sessionInfo.authenticated) {
      // Try to get org info
      let orgName = '';
      try {
        const orgInfo = await salesforceAPI.getOrgInfo(sessionInfo.serverUrl, sessionInfo);
        orgName = orgInfo?.Name || orgInfo?.OrganizationName || '';
      } catch {
        // Extract from URL
        const urlMatch = tab.url.match(/https?:\/\/([^.]+)/);
        orgName = urlMatch ? urlMatch[1] : 'Salesforce Org';
      }
      
      return {
        authenticated: true,
        orgName,
        serverUrl: sessionInfo.serverUrl,
      };
    }
    
    return { authenticated: false };
  } catch (error) {
    return { authenticated: false };
  }
}

/**
 * Message listener
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'download-changeset') {
    handleDownloadChangeset(message, sender)
      .then(sendResponse)
      .catch(error => sendResponse({ error: extractErrorMessage(error) }));
    return true;
  }
  
  if (message.action === 'get-session-info') {
    getSessionInfo()
      .then(sendResponse)
      .catch(() => sendResponse({ authenticated: false }));
    return true;
  }
  
  if (message.action === 'cancel-download') {
    // Mark active downloads for this tab as cancelled
    for (const [id, download] of activeDownloads.entries()) {
      if (download.tabId === sender.tab?.id) {
        download.cancelled = true;
        logger.info('Download cancellation requested', { downloadId: id });
      }
    }
    sendResponse({ success: true });
    return true;
  }

  if (message.action === 'get-changeset-from-tab') {
    // Forward to content script
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      if (tabs[0]?.id) {
        try {
          const response = await chrome.tabs.sendMessage(tabs[0].id, { action: 'get-changeset-info' });
          sendResponse(response);
        } catch {
          sendResponse({ isChangesetPage: false });
        }
      } else {
        sendResponse({ isChangesetPage: false });
      }
    });
    return true;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  logger.info('Extension installed');
});

