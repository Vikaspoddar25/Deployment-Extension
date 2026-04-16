/**
 * Configuration and constants
 */

// Use var for global scope in service worker
var CONFIG = {
  // Salesforce API settings
  API: {
    DEFAULT_VERSION: '58.0',
    VERSION_ENDPOINT: '/services/data/',
    TOOLING_ENDPOINT: '/services/data/v{version}/tooling',
    METADATA_ENDPOINT: '/services/data/v{version}/tooling/sobjects',
    QUERY_ENDPOINT: '/services/data/v{version}/tooling/query/',
    TIMEOUT: 30000, // 30 seconds
    MAX_RETRIES: 3,
    RETRY_DELAY: 1000, // 1 second base delay
    RATE_LIMIT_RETRY_DELAY: 60000, // 1 minute for rate limits
    POLL_INTERVAL_MS: 2500, // Metadata API polling interval
    MAX_POLL_WAIT_MS: 300000, // 5 minutes max wait for retrieve
    CONCURRENT_DOWNLOADS: 5, // Parallel component downloads in Tooling API fallback
  },

  // Changeset detection
  CHANGESET: {
    URL_PATTERN: /\/changemgmt\/outboundChangesetDetailPage/i,
    ID_PARAM: 'changeSetId',
    STATES: ['Open', 'Uploaded', 'Deployed'],
  },

  // Mapping from UI/display component type names to Metadata API type names
  METADATA_TYPE_MAP: {
    'Apex Class': 'ApexClass',
    'Apex Trigger': 'ApexTrigger',
    'Visualforce Page': 'ApexPage',
    'Visualforce Component': 'ApexComponent',
    'Custom Object': 'CustomObject',
    'Custom Field': 'CustomField',
    'Layout': 'Layout',
    'Static Resource': 'StaticResource',
    'Profile': 'Profile',
    'Permission Set': 'PermissionSet',
    'Workflow Rule': 'Workflow',
    'Workflow': 'Workflow',
    'Validation Rule': 'ValidationRule',
    'Lightning Web Component': 'LightningComponentBundle',
    'Aura Component': 'AuraDefinitionBundle',
    'Custom Label': 'CustomLabels',
    'Flow': 'Flow',
    'Email Template': 'EmailTemplate',
    'Report': 'Report',
    'Dashboard': 'Dashboard',
    'Custom Application': 'CustomApplication',
    'Custom Tab': 'CustomTab',
    'Record Type': 'RecordType',
    'Assignment Rules': 'AssignmentRules',
    'Auto Response Rules': 'AutoResponseRules',
    'Escalation Rules': 'EscalationRules',
    'Custom Metadata': 'CustomMetadata',
    'Flexi Page': 'FlexiPage',
    'Quick Action': 'QuickAction',
    'Compact Layout': 'CompactLayout',
    'Custom Permission': 'CustomPermission',
    'Custom Setting': 'CustomSettings',
    'Custom Label (Labels)': 'CustomLabels',
  },

  // Component types mapping (display name -> config)
  COMPONENT_TYPES: {
    'Apex Class': { folder: 'classes', extension: '.cls', metadataExtension: '.cls-meta.xml' },
    'ApexClass': { folder: 'classes', extension: '.cls', metadataExtension: '.cls-meta.xml' },
    'Apex Trigger': { folder: 'triggers', extension: '.trigger', metadataExtension: '.trigger-meta.xml' },
    'ApexTrigger': { folder: 'triggers', extension: '.trigger', metadataExtension: '.trigger-meta.xml' },
    'Visualforce Page': { folder: 'pages', extension: '.page', metadataExtension: '.page-meta.xml' },
    'ApexPage': { folder: 'pages', extension: '.page', metadataExtension: '.page-meta.xml' },
    'Visualforce Component': { folder: 'components', extension: '.component', metadataExtension: '.component-meta.xml' },
    'ApexComponent': { folder: 'components', extension: '.component', metadataExtension: '.component-meta.xml' },
    'Custom Object': { folder: 'objects', extension: '.object-meta.xml', metadataExtension: '' },
    'CustomObject': { folder: 'objects', extension: '.object-meta.xml', metadataExtension: '' },
    'Custom Field': { folder: 'objects', extension: '.field-meta.xml', metadataExtension: '' },
    'Layout': { folder: 'layouts', extension: '.layout-meta.xml', metadataExtension: '' },
    'Static Resource': { folder: 'staticresources', extension: '.resource', metadataExtension: '.resource-meta.xml' },
    'StaticResource': { folder: 'staticresources', extension: '.resource', metadataExtension: '.resource-meta.xml' },
    'Profile': { folder: 'profiles', extension: '.profile-meta.xml', metadataExtension: '' },
    'Permission Set': { folder: 'permissionsets', extension: '.permissionset-meta.xml', metadataExtension: '' },
    'PermissionSet': { folder: 'permissionsets', extension: '.permissionset-meta.xml', metadataExtension: '' },
    'Workflow Rule': { folder: 'workflows', extension: '.workflow-meta.xml', metadataExtension: '' },
    'Workflow': { folder: 'workflows', extension: '.workflow-meta.xml', metadataExtension: '' },
    'Validation Rule': { folder: 'objects', extension: '.validationRule-meta.xml', metadataExtension: '' },
    'Lightning Web Component': { folder: 'lwc', extension: '', metadataExtension: '' },
    'LightningComponentBundle': { folder: 'lwc', extension: '', metadataExtension: '' },
    'Aura Component': { folder: 'aura', extension: '', metadataExtension: '' },
    'AuraDefinitionBundle': { folder: 'aura', extension: '', metadataExtension: '' },
    'Custom Label': { folder: 'labels', extension: '.labels-meta.xml', metadataExtension: '' },
    'Flow': { folder: 'flows', extension: '.flow-meta.xml', metadataExtension: '' },
    'Email Template': { folder: 'email', extension: '.email', metadataExtension: '.email-meta.xml' },
    'Report': { folder: 'reports', extension: '.report-meta.xml', metadataExtension: '' },
    'Dashboard': { folder: 'dashboards', extension: '.dashboard-meta.xml', metadataExtension: '' },
  },

  // ZIP settings
  ZIP: {
    COMPRESSION_LEVEL: 6, // Standard compression (0-9)
    BASE_PATH: 'force-app/main/default',
    PACKAGE_XML_PATH: 'force-app/main/default/package.xml',
  },

  // Authentication
  AUTH: {
    SESSION_COOKIE: 'sid',
    get OAUTH_REDIRECT_URI() { return chrome.runtime.getURL('popup/oauth.html'); },
    TOKEN_STORAGE_KEY: 'sf_oauth_tokens',
    SESSION_STORAGE_KEY: 'sf_session_info',
    SESSION_CACHE_TIMEOUT: 5 * 60 * 1000, // 5 minutes
  },

  // UI settings
  UI: {
    BUTTON_ID: 'sf-changeset-download-btn',
    CONFIRM_DIALOG_ID: 'sf-changeset-confirm-dialog',
    TOAST_ID: 'sf-changeset-toast',
    ERROR_MODAL_ID: 'sf-changeset-error-modal',
    PROGRESS_BAR_ID: 'sf-changeset-progress',
  },

  // Download settings
  DOWNLOAD: {
    BATCH_SIZE: 10, // Download 10 components at a time
    PROGRESS_UPDATE_INTERVAL: 100, // Update progress every 100ms
    MAX_FILE_SIZE: 100 * 1024 * 1024, // 100MB max ZIP size
  },

  // Error messages
  ERRORS: {
    NO_SESSION: 'No valid Salesforce session found. Please log in to Salesforce.',
    SESSION_EXPIRED: 'Your Salesforce session has expired. Please refresh the page.',
    NO_CHANGESET_ID: 'Could not find changeset ID. Please ensure you are on a changeset detail page.',
    API_ERROR: 'Error calling Salesforce API',
    RATE_LIMIT: 'Salesforce API rate limit exceeded. Please wait and try again.',
    NETWORK_ERROR: 'Network error. Please check your connection.',
    DOWNLOAD_FAILED: 'Failed to download component',
    ZIP_CREATION_FAILED: 'Failed to create ZIP file',
    AUTH_FAILED: 'Authentication failed. Please try again.',
  },

  // Notification settings
  NOTIFICATIONS: {
    DOWNLOAD_STARTED: 'Download started',
    DOWNLOAD_PROGRESS: 'Download in progress',
    DOWNLOAD_COMPLETE: 'Download complete',
    DOWNLOAD_FAILED: 'Download failed',
    AUTH_REQUIRED: 'Authentication required',
  },
};

/**
 * Shared utility: Escape string for XML
 */
function escapeXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Also assign to self for explicit access
self.CONFIG = CONFIG;
self.escapeXml = escapeXml;

