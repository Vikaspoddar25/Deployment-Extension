/**
 * Salesforce API integration
 * Simplified to work with page-scraped components
 */

// Globals are set by importScripts - CONFIG, logger, authHandler available from previous scripts

class SalesforceAPI {
  constructor() {
    this.apiVersion = null;
  }

  /**
   * Escape string for SOQL query to prevent injection
   * @param {string} str - The string to escape
   * @returns {string} - SOQL-safe escaped string
   */
  escapeSoql(str) {
    if (!str) return '';
    // Escape SOQL special characters: single quotes, backslashes, and other reserved chars
    return str
      .replace(/\\/g, '\\\\')  // Escape backslashes first
      .replace(/'/g, "\\'")     // Escape single quotes
      .replace(/"/g, '\\"')     // Escape double quotes
      .replace(/\n/g, '\\n')    // Escape newlines
      .replace(/\r/g, '\\r')    // Escape carriage returns
      .replace(/\t/g, '\\t');   // Escape tabs
  }

  /**
   * Escape string for XML (SOAP body) - delegates to shared utility
   */
  escapeXml(str) {
    return escapeXml(str);
  }

  /**
   * Build package types array for Metadata API retrieve from scraped components.
   * Groups components by Metadata API type; skips unmapped types.
   * @param {Array<{name: string, type: string, apiName?: string}>} components
   * @returns {Array<{name: string, members: string[]}>}
   */
  buildPackageTypesFromComponents(components) {
    const map = CONFIG.METADATA_TYPE_MAP || {};
    const byType = {};

    for (const comp of components || []) {
      const displayType = (comp.type || '').trim();
      const memberName = (comp.apiName || comp.name || '').trim();
      if (!memberName) continue;

      const apiType = map[displayType];
      if (!apiType) {
        logger.debug('No Metadata API mapping for type', { displayType, memberName });
        continue;
      }

      if (!byType[apiType]) {
        byType[apiType] = [];
      }
      if (!byType[apiType].includes(memberName)) {
        byType[apiType].push(memberName);
      }
    }

    return Object.keys(byType).map(name => ({ name, members: byType[name] }));
  }

  /**
   * Initiate Metadata API retrieve (async). Returns job id for polling.
   * @param {Array<{name: string, members: string[]}>} packageTypes
   * @param {string} serverUrl
   * @param {object} sessionInfo
   * @returns {Promise<{id: string}>}
   */
  async retrieve(packageTypes, serverUrl, sessionInfo) {
    if (!this.apiVersion) {
      await this.detectAPIVersion(serverUrl, sessionInfo);
    }

    if (!packageTypes || packageTypes.length === 0) {
      throw new Error('No package types to retrieve');
    }

    const version = this.apiVersion;
    const sessionId = sessionInfo.sessionId || sessionInfo.accessToken || '';

    const typesXml = packageTypes.map(t => {
      const membersXml = (t.members || [])
        .map(m => `<members>${this.escapeXml(m)}</members>`)
        .join('');
      return `<types>${membersXml}<name>${this.escapeXml(t.name)}</name></types>`;
    }).join('');

    const body = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:met="http://soap.sforce.com/2006/04/metadata">
  <soapenv:Header>
    <met:SessionHeader>
      <met:sessionId>${this.escapeXml(sessionId)}</met:sessionId>
    </met:SessionHeader>
  </soapenv:Header>
  <soapenv:Body>
    <met:retrieve>
      <met:retrieveRequest>
        <met:apiVersion>${this.escapeXml(version)}</met:apiVersion>
        <met:unpackaged>${typesXml}</met:unpackaged>
      </met:retrieveRequest>
    </met:retrieve>
  </soapenv:Body>
</soapenv:Envelope>`;

    const url = `${serverUrl.replace(/\/$/, '')}/services/Soap/m/${version}`;
    const headers = authHandler.getAuthHeaders(sessionInfo);
    const reqHeaders = {
      ...headers,
      'Content-Type': 'text/xml; charset=utf-8',
      'SOAPAction': '""',
    };

    const response = await fetch(url, {
      method: 'POST',
      headers: reqHeaders,
      body: body,
    });

    const text = await response.text();
    if (!response.ok) {
      logger.debug('Metadata retrieve request failed', { status: response.status, text: text.slice(0, 500) });
      throw new Error(`Metadata API retrieve failed: ${response.status}`);
    }

    const idMatch = text.match(/<(?:\w+:)?id>([^<]+)<\/(?:\w+:)?id>/);
    if (!idMatch || !idMatch[1]) {
      const faultMatch = text.match(/<faultstring>([^<]*)<\/faultstring>/);
      const fault = faultMatch ? faultMatch[1] : 'Unknown error';
      throw new Error(fault);
    }

    return { id: idMatch[1].trim() };
  }

  /**
   * Poll Metadata API retrieve status. When done, returns { done, success, status, zipFile }.
   * @param {string} retrieveId
   * @param {string} serverUrl
   * @param {object} sessionInfo
   * @returns {Promise<{done: boolean, success?: boolean, status?: string, zipFile?: string}>}
   */
  async checkRetrieveStatus(retrieveId, serverUrl, sessionInfo) {
    if (!this.apiVersion) {
      await this.detectAPIVersion(serverUrl, sessionInfo);
    }

    const version = this.apiVersion;
    const sessionId = sessionInfo.sessionId || sessionInfo.accessToken || '';

    const body = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:met="http://soap.sforce.com/2006/04/metadata">
  <soapenv:Header>
    <met:SessionHeader>
      <met:sessionId>${this.escapeXml(sessionId)}</met:sessionId>
    </met:SessionHeader>
  </soapenv:Header>
  <soapenv:Body>
    <met:checkRetrieveStatus>
      <met:asyncProcessId>${this.escapeXml(retrieveId)}</met:asyncProcessId>
    </met:checkRetrieveStatus>
  </soapenv:Body>
</soapenv:Envelope>`;

    const url = `${serverUrl.replace(/\/$/, '')}/services/Soap/m/${version}`;
    const headers = authHandler.getAuthHeaders(sessionInfo);
    const reqHeaders = {
      ...headers,
      'Content-Type': 'text/xml; charset=utf-8',
      'SOAPAction': '""',
    };

    const response = await fetch(url, {
      method: 'POST',
      headers: reqHeaders,
      body: body,
    });

    const text = await response.text();
    if (!response.ok) {
      logger.debug('checkRetrieveStatus request failed', { status: response.status });
      throw new Error(`checkRetrieveStatus failed: ${response.status}`);
    }

    const doneMatch = text.match(/<(?:\w+:)?done>([^<]+)<\/(?:\w+:)?done>/);
    const done = doneMatch ? doneMatch[1].trim().toLowerCase() === 'true' : false;

    const successMatch = text.match(/<(?:\w+:)?success>([^<]+)<\/(?:\w+:)?success>/);
    const success = successMatch ? successMatch[1].trim().toLowerCase() === 'true' : undefined;

    const statusMatch = text.match(/<(?:\w+:)?status>([^<]*)<\/(?:\w+:)?status>/);
    const status = statusMatch ? statusMatch[1].trim() : undefined;

    let zipFile = null;
    const zipMatch = text.match(/<(?:\w+:)?zipFile>([^<]*)<\/(?:\w+:)?zipFile>/);
    if (zipMatch && zipMatch[1]) {
      zipFile = zipMatch[1].trim();
    }

    const messageMatch = text.match(/<(?:\w+:)?message>([^<]*)<\/(?:\w+:)?message>/);
    const message = messageMatch ? messageMatch[1].trim() : undefined;

    if (done && !success && message) {
      logger.debug('Retrieve failed', { status, message });
    }

    return { done, success, status, zipFile, message };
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

      // Escape component name for SOQL safety
      const safeName = this.escapeSoql(componentName);

      // Map component types to API objects (using escaped name)
      const typeMapping = {
        'Apex Class': { object: 'ApexClass', bodyField: 'Body', query: `SELECT Id, Body, ApiVersion FROM ApexClass WHERE Name = '${safeName}'` },
        'Apex Trigger': { object: 'ApexTrigger', bodyField: 'Body', query: `SELECT Id, Body, ApiVersion FROM ApexTrigger WHERE Name = '${safeName}'` },
        'Visualforce Page': { object: 'ApexPage', bodyField: 'Markup', query: `SELECT Id, Markup, ApiVersion FROM ApexPage WHERE Name = '${safeName}'` },
        'Visualforce Component': { object: 'ApexComponent', bodyField: 'Markup', query: `SELECT Id, Markup, ApiVersion FROM ApexComponent WHERE Name = '${safeName}'` },
        'Static Resource': { object: 'StaticResource', bodyField: 'Body', query: `SELECT Id, Body, ContentType FROM StaticResource WHERE Name = '${safeName}'` },
        'Lightning Web Component': { object: 'LightningComponentBundle', bodyField: null, query: null },
        'Aura Component': { object: 'AuraDefinitionBundle', bodyField: null, query: null },
      };

      const typeConfig = typeMapping[componentType];

      // Validate component type is known before making API calls
      if (!typeConfig && !CONFIG.METADATA_TYPE_MAP[componentType]) {
        logger.debug('Unknown component type, skipping API fetch', { componentType, componentName });
        return { content: null, metadata: null };
      }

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

      // Handle LWC bundles
      if (componentType === 'Lightning Web Component' || componentType === 'LightningComponentBundle') {
        return await this.getLwcBundleFiles(componentName, serverUrl, sessionInfo);
      }

      // Handle Aura bundles
      if (componentType === 'Aura Component' || componentType === 'AuraDefinitionBundle') {
        return await this.getAuraBundleFiles(componentName, serverUrl, sessionInfo);
      }

      return { content, metadata };
    } catch (error) {
      logger.debug('Error getting component body', { componentType, componentName, error: error.message });
      return { content: null, metadata: null };
    }
  }

  /**
   * Get all files in a Lightning Web Component bundle
   */
  async getLwcBundleFiles(componentName, serverUrl, sessionInfo) {
    try {
      const headers = authHandler.getAuthHeaders(sessionInfo);
      const safeName = this.escapeSoql(componentName);
      
      // First, get the bundle ID
      const bundleQuery = `SELECT Id, DeveloperName, ApiVersion FROM LightningComponentBundle WHERE DeveloperName = '${safeName}'`;
      const bundleUrl = `${serverUrl}/services/data/v${this.apiVersion}/tooling/query/?q=${encodeURIComponent(bundleQuery)}`;
      const bundleResponse = await fetch(bundleUrl, { headers });
      
      if (!bundleResponse.ok) {
        return { content: null, metadata: null, bundleFiles: [] };
      }
      
      const bundleData = await bundleResponse.json();
      if (!bundleData.records || bundleData.records.length === 0) {
        return { content: null, metadata: null, bundleFiles: [] };
      }
      
      const bundleId = bundleData.records[0].Id;
      const apiVersion = bundleData.records[0].ApiVersion;
      
      // Get all resources in the bundle
      const resourceQuery = `SELECT Id, FilePath, Source FROM LightningComponentResource WHERE LightningComponentBundleId = '${bundleId}'`;
      const resourceUrl = `${serverUrl}/services/data/v${this.apiVersion}/tooling/query/?q=${encodeURIComponent(resourceQuery)}`;
      const resourceResponse = await fetch(resourceUrl, { headers });
      
      if (!resourceResponse.ok) {
        return { content: null, metadata: null, bundleFiles: [] };
      }
      
      const resourceData = await resourceResponse.json();
      const bundleFiles = (resourceData.records || []).map(record => ({
        filePath: record.FilePath,
        content: record.Source || '',
      }));
      
      logger.debug('LWC bundle files retrieved', { componentName, fileCount: bundleFiles.length });
      
      return {
        content: null,
        metadata: { apiVersion },
        bundleFiles,
        isBundle: true,
      };
    } catch (error) {
      logger.debug('Error getting LWC bundle files', { componentName, error: error.message });
      return { content: null, metadata: null, bundleFiles: [] };
    }
  }

  /**
   * Get all files in an Aura Component bundle
   */
  async getAuraBundleFiles(componentName, serverUrl, sessionInfo) {
    try {
      const headers = authHandler.getAuthHeaders(sessionInfo);
      const safeName = this.escapeSoql(componentName);
      
      // First, get the bundle ID
      const bundleQuery = `SELECT Id, DeveloperName, ApiVersion FROM AuraDefinitionBundle WHERE DeveloperName = '${safeName}'`;
      const bundleUrl = `${serverUrl}/services/data/v${this.apiVersion}/tooling/query/?q=${encodeURIComponent(bundleQuery)}`;
      const bundleResponse = await fetch(bundleUrl, { headers });
      
      if (!bundleResponse.ok) {
        return { content: null, metadata: null, bundleFiles: [] };
      }
      
      const bundleData = await bundleResponse.json();
      if (!bundleData.records || bundleData.records.length === 0) {
        return { content: null, metadata: null, bundleFiles: [] };
      }
      
      const bundleId = bundleData.records[0].Id;
      const apiVersion = bundleData.records[0].ApiVersion;
      
      // Get all definitions in the bundle
      const defQuery = `SELECT Id, DefType, Source FROM AuraDefinition WHERE AuraDefinitionBundleId = '${bundleId}'`;
      const defUrl = `${serverUrl}/services/data/v${this.apiVersion}/tooling/query/?q=${encodeURIComponent(defQuery)}`;
      const defResponse = await fetch(defUrl, { headers });
      
      if (!defResponse.ok) {
        return { content: null, metadata: null, bundleFiles: [] };
      }
      
      const defData = await defResponse.json();
      
      // Map DefType to file extensions
      const defTypeToExt = {
        'APPLICATION': '.app',
        'COMPONENT': '.cmp',
        'EVENT': '.evt',
        'INTERFACE': '.intf',
        'CONTROLLER': 'Controller.js',
        'HELPER': 'Helper.js',
        'RENDERER': 'Renderer.js',
        'STYLE': '.css',
        'DOCUMENTATION': '.auradoc',
        'SVG': '.svg',
        'DESIGN': '.design',
        'TOKENS': '.tokens',
      };
      
      const bundleFiles = (defData.records || []).map(record => {
        const ext = defTypeToExt[record.DefType] || '.txt';
        const fileName = ext.startsWith('.') 
          ? `${componentName}${ext}` 
          : `${componentName}${ext}`;
        return {
          filePath: `aura/${componentName}/${fileName}`,
          content: record.Source || '',
          defType: record.DefType,
        };
      });
      
      logger.debug('Aura bundle files retrieved', { componentName, fileCount: bundleFiles.length });
      
      return {
        content: null,
        metadata: { apiVersion },
        bundleFiles,
        isBundle: true,
      };
    } catch (error) {
      logger.debug('Error getting Aura bundle files', { componentName, error: error.message });
      return { content: null, metadata: null, bundleFiles: [] };
    }
  }
}

// Create singleton instance (use var for global scope)
var salesforceAPI = new SalesforceAPI();

// Also assign to self for explicit access
self.salesforceAPI = salesforceAPI;
