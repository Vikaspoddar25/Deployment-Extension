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
    
    // Remove loading spinner
    const spinner = document.getElementById('status-spinner');
    if (spinner) spinner.remove();

    if (response && response.authenticated) {
      statusCard.className = 'status-card connected';
      orgName.textContent = response.orgName || 'Salesforce Org';
      statusText.textContent = 'Connected';
    } else {
      statusCard.className = 'status-card disconnected';
      orgName.textContent = 'Not Connected';
      statusText.textContent = response?.reason || 'Please log in to Salesforce';
    }
  } catch (error) {
    const spinner = document.getElementById('status-spinner');
    if (spinner) spinner.remove();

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
