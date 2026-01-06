/**
 * Salesforce API integration
 * Simplified to work with page-scraped components
 */

// Use globals when loaded via importScripts
const CONFIG = typeof self !== 'undefined' && self.CONFIG ? self.CONFIG : {};
const logger = typeof self !== 'undefined' && self.logger ? self.logger : console;
const authHandler = typeof self !== 'undefined' && self.authHandler ? self.authHandler : null;

class SalesforceAPI {
  constructor() {
    this.apiVersion = null;
  }

  /**
   * Detect API version from Salesforce org
   */
  async detectAPIVersion(serverUrl, sessionInfo) {
    try {
      if (sessionInfo.apiVersions && sessionInfo.apiVersions.length > 0) {
        this.apiVersion = sessionInfo.apiVersions
          .map(v => v.version)
          .sort((a, b) => parseFloat(b) - parseFloat(a))[0];
        return this.apiVersion;
      }

      const response = await fetch(`${serverUrl}/services/data/`, {
        headers: authHandler.getAuthHeaders(sessionInfo),
      });

      if (response.ok) {
        const versions = await response.json();
        if (versions && versions.length > 0) {
          this.apiVersion = versions[versions.length - 1].version;
          return this.apiVersion;
        }
      }

      this.apiVersion = CONFIG.API.DEFAULT_VERSION;
      return this.apiVersion;
    } catch {
      this.apiVersion = CONFIG.API.DEFAULT_VERSION;
      return this.apiVersion;
    }
  }

  /**
   * Get org info
   */
  async getOrgInfo(serverUrl, sessionInfo) {
    try {
      if (!this.apiVersion) {
        await this.detectAPIVersion(serverUrl, sessionInfo);
      }

      const response = await fetch(
        `${serverUrl}/services/data/v${this.apiVersion}/query/?q=SELECT+Id,Name,OrganizationType+FROM+Organization+LIMIT+1`,
        { headers: authHandler.getAuthHeaders(sessionInfo) }
      );

      if (response.ok) {
        const data = await response.json();
        return data.records?.[0] || {};
      }
      return {};
    } catch {
      return {};
    }
  }

  /**
   * Get component body based on type
   */
  async getComponentBody(componentType, componentName, serverUrl, sessionInfo) {
    try {
      if (!this.apiVersion) {
        await this.detectAPIVersion(serverUrl, sessionInfo);
      }

      const headers = authHandler.getAuthHeaders(sessionInfo);
      let content = null;
      let metadata = null;

      // Map component types to API objects
      const typeMapping = {
        'Apex Class': { object: 'ApexClass', bodyField: 'Body', query: `SELECT Id, Body, ApiVersion FROM ApexClass WHERE Name = '${componentName}'` },
        'Apex Trigger': { object: 'ApexTrigger', bodyField: 'Body', query: `SELECT Id, Body, ApiVersion FROM ApexTrigger WHERE Name = '${componentName}'` },
        'Visualforce Page': { object: 'ApexPage', bodyField: 'Markup', query: `SELECT Id, Markup, ApiVersion FROM ApexPage WHERE Name = '${componentName}'` },
        'Visualforce Component': { object: 'ApexComponent', bodyField: 'Markup', query: `SELECT Id, Markup, ApiVersion FROM ApexComponent WHERE Name = '${componentName}'` },
        'Static Resource': { object: 'StaticResource', bodyField: 'Body', query: `SELECT Id, Body, ContentType FROM StaticResource WHERE Name = '${componentName}'` },
        'Lightning Web Component': { object: 'LightningComponentBundle', bodyField: null, query: null },
        'Aura Component': { object: 'AuraDefinitionBundle', bodyField: null, query: null },
      };

      const typeConfig = typeMapping[componentType];
      
      if (typeConfig && typeConfig.query) {
        const queryUrl = `${serverUrl}/services/data/v${this.apiVersion}/tooling/query/?q=${encodeURIComponent(typeConfig.query)}`;
        const response = await fetch(queryUrl, { headers });

        if (response.ok) {
          const data = await response.json();
          if (data.records && data.records.length > 0) {
            const record = data.records[0];
            content = record[typeConfig.bodyField] || '';
            metadata = { apiVersion: record.ApiVersion || this.apiVersion };
          }
        }
      }

      return { content, metadata };
    } catch (error) {
      logger.debug('Error getting component body', { componentType, componentName, error: error.message });
      return { content: null, metadata: null };
    }
  }
}

const salesforceAPI = new SalesforceAPI();

// Export to global scope for importScripts
if (typeof self !== 'undefined') {
  self.salesforceAPI = salesforceAPI;
}
