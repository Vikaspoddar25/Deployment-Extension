/**
 * Content script for detecting changeset pages and injecting UI
 * Supports both inbound and outbound changesets in Classic and Lightning
 */

const CONTENT_CONFIG = {
  CHANGESET: {
    // URL patterns for both Classic and Lightning
    OUTBOUND_PATTERN: /outboundChangeSetDetailPage|OutboundChangeSet/i,
    INBOUND_PATTERN: /inboundChangeSetDetailPage|InboundChangeSet/i,
    ID_PARAM: 'id',
  },
  UI: {
    BUTTON_ID: 'sf-changeset-download-btn',
    CONFIRM_DIALOG_ID: 'sf-changeset-confirm-dialog',
    TOAST_ID: 'sf-changeset-toast',
  },
};

(function() {
  'use strict';

  let downloadButton = null;
  let cancelButton = null;
  let progressBar = null;
  let isDownloading = false;
  let changesetId = null;
  let changesetName = null;
  let changesetType = null; // 'inbound' or 'outbound'

  /**
   * Check if current page is an inbound or outbound changeset detail page
   */
  function isChangesetPage() {
    const url = window.location.href;
    const decodedUrl = decodeURIComponent(url);
    
    // Check for outbound changeset
    if (CONTENT_CONFIG.CHANGESET.OUTBOUND_PATTERN.test(url) || CONTENT_CONFIG.CHANGESET.OUTBOUND_PATTERN.test(decodedUrl)) {
      changesetType = 'outbound';
      return true;
    }
    
    // Check for inbound changeset
    if (CONTENT_CONFIG.CHANGESET.INBOUND_PATTERN.test(url) || CONTENT_CONFIG.CHANGESET.INBOUND_PATTERN.test(decodedUrl)) {
      changesetType = 'inbound';
      return true;
    }
    
    // Check page content for changeset indicators
    const pageText = document.body?.innerText || '';
    if (pageText.includes('Change Set Detail') || pageText.includes('Change Set Components')) {
      if (pageText.includes('Outbound Change Set') || url.toLowerCase().includes('outbound')) {
        changesetType = 'outbound';
        return true;
      }
      if (pageText.includes('Inbound Change Set') || url.toLowerCase().includes('inbound')) {
        changesetType = 'inbound';
        return true;
      }
    }
    
    return false;
  }

  /**
   * Extract changeset ID from URL (supports Classic and Lightning)
   */
  function extractChangesetId() {
    const url = window.location.href;
    const decodedUrl = decodeURIComponent(url);
    
    // Lightning URL pattern: address=%2Fchangemgmt%2F...%3Fid%3D0A2Oy000000i4Hd
    let match = decodedUrl.match(/[?&]id[=%]([a-zA-Z0-9]{15,18})/i);
    if (match && match[1]) {
      return match[1];
    }
    
    // Try URL parameters
    const urlObj = new URL(url);
    const params = new URLSearchParams(urlObj.search);
    
    let id = params.get('id') || params.get('changeSetId');
    if (id && id.length >= 15) {
      return id;
    }
    
    // Try to extract from address parameter (Lightning)
    const address = params.get('address');
    if (address) {
      const decodedAddress = decodeURIComponent(address);
      match = decodedAddress.match(/[?&]id=([a-zA-Z0-9]{15,18})/i);
      if (match && match[1]) {
        return match[1];
      }
    }
    
    // Try to find Salesforce ID pattern in URL
    match = decodedUrl.match(/[?&=]([0][A-Za-z0-9][a-zA-Z0-9]{13,16})/);
    if (match && match[1]) {
      return match[1];
    }
    
    // Try to get from DOM
    const idInput = document.querySelector('input[name="id"], input[id*="changeSetId"]');
    if (idInput && idInput.value && idInput.value.length >= 15) {
      return idInput.value;
    }
    
    return null;
  }

  /**
   * Get changeset name from page
   */
  function getChangesetName() {
    // Look for Change Set Name in the detail table
    const nameRow = Array.from(document.querySelectorAll('td, th')).find(el => 
      el.textContent && el.textContent.trim() === 'Change Set Name'
    );
    if (nameRow) {
      const nextCell = nameRow.nextElementSibling;
      if (nextCell && nextCell.textContent) {
        return nextCell.textContent.trim();
      }
    }
    
    // Try page header
    const header = document.querySelector('h1, h2, .pageDescription');
    if (header && header.textContent) {
      const text = header.textContent.trim();
      if (text && !text.includes('Change Set') && text.length < 100) {
        return text;
      }
    }
    
    return 'Changeset';
  }

  /**
   * Extract components from the page table
   */
  function extractComponentsFromPage() {
    const components = [];
    
    // Find the Change Set Components table
    const tables = document.querySelectorAll('table');
    
    for (const table of tables) {
      const headerRow = table.querySelector('tr');
      if (!headerRow) continue;
      
      const headers = Array.from(headerRow.querySelectorAll('th, td')).map(h => 
        (h.textContent || '').trim().toLowerCase()
      );
      
      // Check if this is the components table
      const hasNameCol = headers.includes('name') || headers.includes('api name');
      const hasTypeCol = headers.includes('type');
      
      if (!hasNameCol && !hasTypeCol) continue;
      
      const nameIdx = headers.findIndex(h => h === 'name' || h === 'api name');
      const typeIdx = headers.findIndex(h => h === 'type');
      const apiNameIdx = headers.findIndex(h => h === 'api name');
      
      // Get data rows
      const rows = table.querySelectorAll('tr');
      for (let i = 1; i < rows.length; i++) {
        const cells = rows[i].querySelectorAll('td');
        if (cells.length < 2) continue;
        
        const name = cells[nameIdx >= 0 ? nameIdx : 1]?.textContent?.trim() || '';
        const type = cells[typeIdx >= 0 ? typeIdx : 3]?.textContent?.trim() || '';
        const apiName = cells[apiNameIdx >= 0 ? apiNameIdx : cells.length - 1]?.textContent?.trim() || name;
        
        if (name && type) {
          components.push({
            name: name,
            type: type,
            apiName: apiName,
          });
        }
      }
      
      if (components.length > 0) break;
    }
    
    return components;
  }

  /**
   * Find the Clone button container in Change Set Detail section
   */
  function findCloneButtonContainer() {
    // Find all buttons/inputs with value "Clone"
    const allButtons = document.querySelectorAll('input[type="button"], input[type="submit"], button');
    
    for (const btn of allButtons) {
      const text = (btn.value || btn.textContent || '').trim().toLowerCase();
      if (text === 'clone') {
        // Return the parent container
        return btn.parentNode;
      }
    }
    
    return null;
  }

  /**
   * Create download button (matching Salesforce Classic style)
   */
  function createDownloadButton() {
    const button = document.createElement('input');
    button.type = 'button';
    button.id = CONTENT_CONTENT_CONFIG.UI.BUTTON_ID;
    button.value = 'Download ZIP';
    button.className = 'btn sf-changeset-download-btn';

    button.addEventListener('click', handleDownloadClick);

    return button;
  }

  /**
   * Show/update/hide the progress bar during downloads
   */
  function updateProgressBar(completed, total) {
    if (!progressBar) {
      progressBar = document.createElement('div');
      progressBar.className = 'sf-changeset-progress';
      progressBar.innerHTML = '<div class="progress-bar"></div>';
      // Insert after the download button's parent row
      if (downloadButton && downloadButton.parentNode) {
        downloadButton.parentNode.parentNode?.insertBefore(progressBar, downloadButton.parentNode.nextSibling);
      }
    }
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    const bar = progressBar.querySelector('.progress-bar');
    if (bar) bar.style.width = `${pct}%`;
    progressBar.style.display = '';
  }

  function hideProgressBar() {
    if (progressBar) {
      progressBar.style.display = 'none';
      const bar = progressBar.querySelector('.progress-bar');
      if (bar) bar.style.width = '0%';
    }
  }

  /**
   * Create cancel button (shown during downloads)
   */
  function createCancelButton() {
    const button = document.createElement('input');
    button.type = 'button';
    button.id = 'sf-changeset-cancel-btn';
    button.value = 'Cancel';
    button.className = 'btn';
    button.style.cssText = 'margin-left: 4px; display: none;';
    button.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'cancel-download' });
      button.style.display = 'none';
    });
    return button;
  }

  /**
   * Update button state
   */
  function updateButtonState(state, text = null) {
    if (!downloadButton) return;

    switch (state) {
      case 'normal':
        downloadButton.disabled = false;
        downloadButton.value = text || 'Download ZIP';
        downloadButton.classList.remove('loading');
        if (cancelButton) cancelButton.style.display = 'none';
        break;
      case 'loading':
        downloadButton.disabled = true;
        downloadButton.value = text || 'Downloading...';
        downloadButton.classList.add('loading');
        if (cancelButton) cancelButton.style.display = '';
        break;
      case 'disabled':
        downloadButton.disabled = true;
        downloadButton.value = text || 'Download ZIP';
        downloadButton.classList.remove('loading');
        if (cancelButton) cancelButton.style.display = 'none';
        break;
    }
  }

  /**
   * Show toast notification
   */
  function showToast(message, type = 'info') {
    // Remove existing toast
    const existingToast = document.getElementById(CONTENT_CONFIG.UI.TOAST_ID);
    if (existingToast) {
      existingToast.remove();
    }

    const toast = document.createElement('div');
    toast.id = CONTENT_CONFIG.UI.TOAST_ID;
    toast.className = `sf-changeset-toast ${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    // Trigger show animation on next frame
    requestAnimationFrame(() => toast.classList.add('show'));

    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  /**
   * Show confirmation dialog
   */
  function showConfirmationDialog(callback) {
    const components = extractComponentsFromPage();

    const dialog = document.createElement('div');
    dialog.id = CONTENT_CONFIG.UI.CONFIRM_DIALOG_ID;
    dialog.className = 'sf-changeset-confirm-dialog';

    dialog.innerHTML = `
      <div class="dialog-overlay"></div>
      <div class="dialog-content">
        <h2>Download Changeset</h2>
        <p>Download all components from this changeset as a ZIP file?</p>
        <div class="dialog-info">
          <p><strong>Name:</strong> ${changesetName || 'Unknown'}</p>
          <p><strong>Type:</strong> ${changesetType === 'inbound' ? 'Inbound' : 'Outbound'} Change Set</p>
          <p><strong>Components:</strong> ${components.length} items</p>
        </div>
        <div class="dialog-actions">
          <button class="cancel-btn">Cancel</button>
          <button class="confirm-btn">Download</button>
        </div>
      </div>
    `;

    document.body.appendChild(dialog);

    dialog.querySelector('.confirm-btn').addEventListener('click', () => {
      dialog.remove();
      callback(true, components);
    });

    dialog.querySelector('.cancel-btn').addEventListener('click', () => {
      dialog.remove();
      callback(false);
    });

    dialog.querySelector('.dialog-overlay').addEventListener('click', () => {
      dialog.remove();
      callback(false);
    });
  }

  /**
   * Handle download button click
   */
  function handleDownloadClick() {
    if (isDownloading) return;

    if (!changesetId) {
      changesetId = extractChangesetId();
      if (!changesetId) {
        showToast('Could not find changeset ID', 'error');
        return;
      }
    }

    showConfirmationDialog((confirmed, components) => {
      if (confirmed) {
        initiateDownload(components);
      }
    });
  }

  /**
   * Initiate download
   */
  function initiateDownload(components) {
    isDownloading = true;
    updateButtonState('loading');

    // Send components scraped from page to background script
    chrome.runtime.sendMessage({
      action: 'download-changeset',
      changesetId: changesetId,
      changesetName: changesetName,
      changesetType: changesetType,
      components: components,
      url: window.location.href,
    }, (response) => {
      if (chrome.runtime.lastError) {
        showToast('Error initiating download', 'error');
        isDownloading = false;
        updateButtonState('normal');
        return;
      }

      if (response && response.error) {
        showToast(response.error, 'error');
        isDownloading = false;
        updateButtonState('normal');
      }
    });
  }

  /**
   * Listen for messages from background script
   */
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'download-progress') {
      updateButtonState('loading', `${message.completed}/${message.total}`);
      updateProgressBar(message.completed, message.total);
    } else if (message.action === 'download-complete') {
      isDownloading = false;
      updateButtonState('normal');
      hideProgressBar();
      showToast('Download completed!', 'success');
    } else if (message.action === 'download-error') {
      isDownloading = false;
      updateButtonState('normal');
      hideProgressBar();
      showToast(message.error || 'Download failed', 'error');
    } else if (message.action === 'download-cancelled') {
      isDownloading = false;
      updateButtonState('normal');
      hideProgressBar();
      showToast('Download cancelled', 'warning');
    } else if (message.action === 'get-changeset-info') {
      // Respond with current changeset info for popup
      sendResponse({
        changesetId: changesetId,
        changesetName: changesetName,
        changesetType: changesetType,
        isChangesetPage: isChangesetPage(),
        components: extractComponentsFromPage(),
      });
      return true;
    }
  });

  /**
   * Initialize content script
   */
  function init() {
    const isSalesforce = window.location.hostname.includes('salesforce.com') ||
                         window.location.hostname.includes('force.com');

    if (!isSalesforce) return;

    if (!isChangesetPage()) return;

    changesetId = extractChangesetId();
    changesetName = getChangesetName();

    function tryInject() {
      if (downloadButton && document.contains(downloadButton)) return;
      injectButton();
    }

    // Try to inject immediately and with delays
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => setTimeout(tryInject, 500));
    } else {
      tryInject();
      [500, 1000, 2000, 3000].forEach(delay => {
        setTimeout(tryInject, delay);
      });
    }

    // Watch for DOM changes (debounced, persistent for SPA navigation)
    let observerDebounceTimer = null;
    const observer = new MutationObserver(() => {
      if (observerDebounceTimer) clearTimeout(observerDebounceTimer);
      observerDebounceTimer = setTimeout(() => {
        if (!downloadButton || !document.contains(downloadButton)) {
          tryInject();
        }
      }, 200);
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    // Re-detect on SPA navigation events (Lightning uses pushState)
    window.addEventListener('popstate', () => setTimeout(tryInject, 500));
    window.addEventListener('hashchange', () => setTimeout(tryInject, 500));
  }

  /**
   * Inject download button next to Clone button
   */
  function injectButton() {
    if (downloadButton && document.contains(downloadButton)) return;

    // Find Clone button container
    const cloneContainer = findCloneButtonContainer();
    if (!cloneContainer) return;

    // Check if already injected
    if (document.getElementById(CONTENT_CONFIG.UI.BUTTON_ID)) {
      downloadButton = document.getElementById(CONTENT_CONFIG.UI.BUTTON_ID);
      return;
    }

    downloadButton = createDownloadButton();
    cancelButton = createCancelButton();

    // Find the Clone button and insert after it
    const cloneBtn = cloneContainer.querySelector('input[value="Clone"], button');
    if (cloneBtn) {
      cloneBtn.parentNode.insertBefore(downloadButton, cloneBtn.nextSibling);
      downloadButton.parentNode.insertBefore(cancelButton, downloadButton.nextSibling);
    } else {
      cloneContainer.appendChild(downloadButton);
      cloneContainer.appendChild(cancelButton);
    }
  }

  init();
})();
