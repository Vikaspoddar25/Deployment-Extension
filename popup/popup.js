/**
 * Popup script - shows changeset info and download button
 */

document.addEventListener('DOMContentLoaded', async () => {
  await loadSessionInfo();
  await loadChangesetInfo();
  setupEventListeners();
});

/**
 * Load session info from background
 */
async function loadSessionInfo() {
  try {
    const response = await chrome.runtime.sendMessage({ action: 'get-session-info' });
    
    const statusCard = document.getElementById('status-card');
    const orgName = document.getElementById('org-name');
    const statusText = document.getElementById('status-text');
    const oauthSection = document.getElementById('oauth-section');
    
    if (response && response.authenticated) {
      statusCard.className = 'status-card connected';
      orgName.textContent = response.orgName || 'Salesforce Org';
      statusText.textContent = 'Connected';
      // Hide OAuth section when logged in
      oauthSection.classList.add('hidden');
    } else {
      statusCard.className = 'status-card disconnected';
      orgName.textContent = 'Not Connected';
      statusText.textContent = response?.reason || 'Please log in to Salesforce';
      // Show OAuth section when not logged in
      oauthSection.classList.remove('hidden');
    }
  } catch (error) {
    const statusCard = document.getElementById('status-card');
    const orgName = document.getElementById('org-name');
    const statusText = document.getElementById('status-text');
    
    statusCard.className = 'status-card disconnected';
    orgName.textContent = 'Error';
    statusText.textContent = 'Could not check connection';
  }
}

/**
 * Load changeset info from current tab
 */
async function loadChangesetInfo() {
  try {
    const response = await chrome.runtime.sendMessage({ action: 'get-changeset-from-tab' });
    
    const changesetSection = document.getElementById('changeset-section');
    const noChangesetSection = document.getElementById('no-changeset-section');
    
    if (response && response.isChangesetPage) {
      changesetSection.style.display = 'block';
      noChangesetSection.style.display = 'none';
      
      document.getElementById('changeset-name').textContent = response.changesetName || 'Unknown';
      document.getElementById('changeset-type').textContent = 
        response.changesetType === 'inbound' ? 'Inbound' : 'Outbound';
      document.getElementById('component-count').textContent = 
        response.components?.length || 0;
    } else {
      changesetSection.style.display = 'none';
      noChangesetSection.style.display = 'block';
    }
  } catch {
    document.getElementById('changeset-section').style.display = 'none';
    document.getElementById('no-changeset-section').style.display = 'block';
  }
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
  // Download button
  document.getElementById('download-btn').addEventListener('click', async () => {
    const btn = document.getElementById('download-btn');
    btn.disabled = true;
    btn.textContent = 'Downloading...';
    
    try {
      // Send message to content script to start download
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) {
        // Click the button on the page
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            const btn = document.getElementById('sf-changeset-download-btn');
            if (btn) btn.click();
          }
        });
      }
    } catch (error) {
      showMessage('Error starting download', 'error');
    }
    
    btn.disabled = false;
    btn.textContent = 'Download ZIP';
  });

  // Save OAuth
  document.getElementById('save-oauth').addEventListener('click', async () => {
    const clientId = document.getElementById('client-id').value.trim();
    const clientSecret = document.getElementById('client-secret').value.trim();
    
    if (!clientId) {
      showMessage('Client ID is required', 'error');
      return;
    }
    
    await chrome.storage.local.set({
      oauth_client_id: clientId,
      oauth_client_secret: clientSecret,
    });
    
    showMessage('OAuth settings saved', 'success');
  });

  // Clear OAuth
  document.getElementById('clear-oauth').addEventListener('click', async () => {
    await chrome.storage.local.remove(['oauth_client_id', 'oauth_client_secret']);
    document.getElementById('client-id').value = '';
    document.getElementById('client-secret').value = '';
    showMessage('OAuth settings cleared', 'success');
  });

  // Load saved OAuth settings
  loadOAuthSettings();
}

/**
 * Load saved OAuth settings
 */
async function loadOAuthSettings() {
  const result = await chrome.storage.local.get(['oauth_client_id', 'oauth_client_secret']);
  if (result.oauth_client_id) {
    document.getElementById('client-id').value = result.oauth_client_id;
  }
  if (result.oauth_client_secret) {
    document.getElementById('client-secret').value = result.oauth_client_secret;
  }
}

/**
 * Show message
 */
function showMessage(text, type = 'info') {
  const container = document.getElementById('message-container');
  const msg = document.createElement('div');
  msg.className = `message ${type}`;
  msg.textContent = text;
  container.innerHTML = '';
  container.appendChild(msg);
  
  setTimeout(() => msg.remove(), 3000);
}
