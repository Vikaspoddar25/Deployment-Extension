/**
 * Content script for detecting changeset pages and injecting UI
 * Supports both inbound and outbound changesets in Classic and Lightning
 */

const CONFIG = {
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
    if (CONFIG.CHANGESET.OUTBOUND_PATTERN.test(url) || CONFIG.CHANGESET.OUTBOUND_PATTERN.test(decodedUrl)) {
      changesetType = 'outbound';
      return true;
    }
    
    // Check for inbound changeset
    if (CONFIG.CHANGESET.INBOUND_PATTERN.test(url) || CONFIG.CHANGESET.INBOUND_PATTERN.test(decodedUrl)) {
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
    button.id = CONFIG.UI.BUTTON_ID;
    button.value = 'Download ZIP';
    button.className = 'btn sf-changeset-download-btn';
    button.style.cssText = 'margin-left: 4px; background: linear-gradient(to bottom, #0070d2 0%, #005fb2 100%); color: white; border: 1px solid #005fb2; border-radius: 3px; padding: 4px 12px; cursor: pointer; font-weight: bold;';
    
    button.addEventListener('click', handleDownloadClick);
    button.addEventListener('mouseover', () => {
      button.style.background = 'linear-gradient(to bottom, #005fb2 0%, #004990 100%)';
    });
    button.addEventListener('mouseout', () => {
      button.style.background = 'linear-gradient(to bottom, #0070d2 0%, #005fb2 100%)';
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
        downloadButton.style.opacity = '1';
        downloadButton.style.cursor = 'pointer';
        break;
      case 'loading':
        downloadButton.disabled = true;
        downloadButton.value = text || 'Downloading...';
        downloadButton.style.opacity = '0.7';
        downloadButton.style.cursor = 'wait';
        break;
      case 'disabled':
        downloadButton.disabled = true;
        downloadButton.value = text || 'Download ZIP';
        downloadButton.style.opacity = '0.5';
        downloadButton.style.cursor = 'not-allowed';
        break;
    }
  }

  /**
   * Show toast notification
   */
  function showToast(message, type = 'info') {
    // Remove existing toast
    const existingToast = document.getElementById(CONFIG.UI.TOAST_ID);
    if (existingToast) {
      existingToast.remove();
    }
    
    const toast = document.createElement('div');
    toast.id = CONFIG.UI.TOAST_ID;
    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      padding: 12px 20px;
      border-radius: 4px;
      color: white;
      font-family: Arial, sans-serif;
      font-size: 14px;
      z-index: 10000;
      box-shadow: 0 2px 10px rgba(0,0,0,0.2);
      transition: opacity 0.3s;
      max-width: 400px;
    `;
    
    switch (type) {
      case 'success':
        toast.style.background = '#04844b';
        break;
      case 'error':
        toast.style.background = '#c23934';
        break;
      case 'warning':
        toast.style.background = '#ffb75d';
        toast.style.color = '#080707';
        break;
      default:
        toast.style.background = '#0070d2';
    }
    
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  /**
   * Show confirmation dialog
   */
  function showConfirmationDialog(callback) {
    const components = extractComponentsFromPage();
    
    const dialog = document.createElement('div');
    dialog.id = CONFIG.UI.CONFIRM_DIALOG_ID;
    dialog.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(0,0,0,0.5);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
    `;
    
    dialog.innerHTML = `
      <div style="background: white; padding: 20px; border-radius: 4px; max-width: 450px; box-shadow: 0 2px 10px rgba(0,0,0,0.3);">
        <h2 style="margin: 0 0 15px 0; font-size: 18px; color: #080707;">Download Changeset</h2>
        <p style="margin: 0 0 15px 0; color: #444;">Download all components from this changeset as a ZIP file?</p>
        <div style="background: #f3f3f3; padding: 10px; border-radius: 4px; margin-bottom: 15px;">
          <p style="margin: 5px 0;"><strong>Name:</strong> ${changesetName || 'Unknown'}</p>
          <p style="margin: 5px 0;"><strong>Type:</strong> ${changesetType === 'inbound' ? 'Inbound' : 'Outbound'} Change Set</p>
          <p style="margin: 5px 0;"><strong>Components:</strong> ${components.length} items</p>
        </div>
        <div style="text-align: right;">
          <button class="cancel-btn" style="padding: 8px 16px; margin-right: 10px; cursor: pointer; border: 1px solid #ccc; background: #fff; border-radius: 3px;">Cancel</button>
          <button class="confirm-btn" style="padding: 8px 16px; cursor: pointer; background: #0070d2; color: white; border: none; border-radius: 3px;">Download</button>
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

    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) {
        dialog.remove();
        callback(false);
      }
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
    } else if (message.action === 'download-complete') {
      isDownloading = false;
      updateButtonState('normal');
      showToast('Download completed!', 'success');
    } else if (message.action === 'download-error') {
      isDownloading = false;
      updateButtonState('normal');
      showToast(message.error || 'Download failed', 'error');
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

    // Watch for DOM changes
    const observer = new MutationObserver(() => {
      if (!downloadButton || !document.contains(downloadButton)) {
        tryInject();
      }
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => observer.disconnect(), 10000);
    }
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
    if (document.getElementById(CONFIG.UI.BUTTON_ID)) {
      downloadButton = document.getElementById(CONFIG.UI.BUTTON_ID);
      return;
    }

    downloadButton = createDownloadButton();
    
    // Find the Clone button and insert after it
    const cloneBtn = cloneContainer.querySelector('input[value="Clone"], button');
    if (cloneBtn) {
      cloneBtn.parentNode.insertBefore(downloadButton, cloneBtn.nextSibling);
    } else {
      cloneContainer.appendChild(downloadButton);
    }
  }

  init();
})();
