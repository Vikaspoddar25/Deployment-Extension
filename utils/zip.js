/**
 * ZIP file creation utility using JSZip
 * Creates ZIP files with standard Salesforce metadata structure
 */

// Globals are set by importScripts - CONFIG and logger available from previous scripts

class ZipCreator {
  constructor() {
    this.zip = null;
    this.components = [];
  }

  /**
   * Initialize new ZIP file
   */
  initialize() {
    // JSZip will be loaded dynamically
    this.zip = null;
    this.components = [];
    logger.debug('ZIP creator initialized');
  }

  /**
   * Load JSZip library
   */
  async loadJSZip() {
    // JSZip is loaded via importScripts in service worker, check global first
    if (typeof JSZip !== 'undefined') {
      return JSZip;
    }

    // Check self (service worker global)
    if (typeof self !== 'undefined' && self.JSZip) {
      return self.JSZip;
    }

    // Check window (content script context)
    if (typeof window !== 'undefined' && window.JSZip) {
      return window.JSZip;
    }

    throw new Error('JSZip library not loaded. Please reload the extension.');
  }

  /**
   * Create new ZIP instance
   */
  async createZip() {
    const JSZip = await this.loadJSZip();
    this.zip = new JSZip();
    logger.debug('New ZIP instance created');
    return this.zip;
  }

  /**
   * Get folder path for component type
   */
  getComponentFolder(componentType) {
    const typeConfig = CONFIG.COMPONENT_TYPES[componentType];
    if (typeConfig && typeConfig.folder) {
      return `${CONFIG.ZIP.BASE_PATH}/${typeConfig.folder}`;
    }
    // Default folder for unknown types
    return `${CONFIG.ZIP.BASE_PATH}/unpackaged`;
  }

  /**
   * Get file extension for component type
   */
  getComponentExtension(componentType) {
    const typeConfig = CONFIG.COMPONENT_TYPES[componentType];
    if (typeConfig && typeConfig.extension) {
      return typeConfig.extension;
    }
    return '';
  }

  /**
   * Get metadata file extension for component type
   */
  getMetadataExtension(componentType) {
    const typeConfig = CONFIG.COMPONENT_TYPES[componentType];
    if (typeConfig && typeConfig.metadataExtension) {
      return typeConfig.metadataExtension;
    }
    return '-meta.xml';
  }

  /**
   * Add component to ZIP
   */
  async addComponent(component) {
    try {
      if (!this.zip) {
        await this.createZip();
      }

      const {
        name,
        type,
        content,
        metadata,
        fileName,
        bundleFiles,
        isBundle,
      } = component;

      logger.debug('Adding component to ZIP', { name, type, isBundle, bundleFileCount: bundleFiles?.length });

      const folder = this.getComponentFolder(type);
      const extension = this.getComponentExtension(type);
      const metaExtension = this.getMetadataExtension(type);

      // Handle bundle components (LWC, Aura)
      if (isBundle && bundleFiles && bundleFiles.length > 0) {
        for (const bundleFile of bundleFiles) {
          // Use the filePath from the bundle or construct it
          let filePath = bundleFile.filePath;
          if (!filePath.startsWith(CONFIG.ZIP.BASE_PATH)) {
            filePath = `${CONFIG.ZIP.BASE_PATH}/${filePath}`;
          }
          this.zip.file(filePath, bundleFile.content || '');
          logger.debug('Bundle file added', { path: filePath });
        }
        
        // Add meta.xml for the bundle
        if (metadata) {
          const metaPath = `${folder}/${name}/${name}.js-meta.xml`;
          const metaContent = this.generateBundleMetadataXML(component);
          this.zip.file(metaPath, metaContent);
        }
      } else {
        // Add main component file
        const componentFileName = fileName || `${name}${extension}`;
        const componentPath = `${folder}/${componentFileName}`;
        
        if (content) {
          this.zip.file(componentPath, content);
          logger.debug('Component file added', { path: componentPath });
        }

        // Add metadata file
        if (metadata) {
          const metadataPath = `${folder}/${name}${metaExtension}`;
          const metadataContent = typeof metadata === 'string' 
            ? metadata 
            : this.generateMetadataXML(component);
          this.zip.file(metadataPath, metadataContent);
          logger.debug('Metadata file added', { path: metadataPath });
        }
      }

      // Track component for package.xml
      this.components.push({
        name,
        type,
      });

      return true;
    } catch (error) {
      logger.error('Error adding component to ZIP', error, { component });
      throw error;
    }
  }

  /**
   * Generate metadata XML for LWC/Aura bundle
   */
  generateBundleMetadataXML(component) {
    const { type, name, apiVersion = '58.0' } = component.metadata || {};
    const version = apiVersion || '58.0';
    
    if (component.type === 'Lightning Web Component' || component.type === 'LightningComponentBundle') {
      return `<?xml version="1.0" encoding="UTF-8"?>
<LightningComponentBundle xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>${version}</apiVersion>
    <isExposed>false</isExposed>
</LightningComponentBundle>`;
    }
    
    // Aura bundle
    return `<?xml version="1.0" encoding="UTF-8"?>
<AuraDefinitionBundle xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>${version}</apiVersion>
</AuraDefinitionBundle>`;
  }

  /**
   * Generate metadata XML for component
   */
  generateMetadataXML(component) {
    const { type, name, apiVersion = '58.0' } = component;
    
    // Basic metadata XML structure
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<${type} xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>${apiVersion}</apiVersion>
</${type}>`;

    return xml;
  }

  /**
   * Map display type names to Metadata API type names
   */
  mapTypeToApiName(displayType) {
    const typeMap = {
      'Apex Class': 'ApexClass',
      'Apex Trigger': 'ApexTrigger',
      'Visualforce Page': 'ApexPage',
      'Visualforce Component': 'ApexComponent',
      'Custom Object': 'CustomObject',
      'Custom Field': 'CustomField',
      'Static Resource': 'StaticResource',
      'Lightning Web Component': 'LightningComponentBundle',
      'Aura Component': 'AuraDefinitionBundle',
      'Permission Set': 'PermissionSet',
      'Workflow Rule': 'Workflow',
      'Validation Rule': 'ValidationRule',
      'Custom Label': 'CustomLabel',
      'Email Template': 'EmailTemplate',
    };
    return typeMap[displayType] || displayType;
  }

  /**
   * Generate package.xml manifest
   */
  generatePackageXML() {
    logger.debug('Generating package.xml', { componentCount: this.components.length });

    // Group components by API type name
    const componentsByType = {};
    this.components.forEach(comp => {
      const apiType = this.mapTypeToApiName(comp.type);
      if (!componentsByType[apiType]) {
        componentsByType[apiType] = [];
      }
      componentsByType[apiType].push(comp.name);
    });

    // Build XML
    let xml = `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
`;

    // Add each type
    Object.keys(componentsByType).sort().forEach(type => {
      xml += `    <types>\n`;
      componentsByType[type].sort().forEach(name => {
        xml += `        <members>${this.escapeXML(name)}</members>\n`;
      });
      xml += `        <name>${type}</name>\n`;
      xml += `    </types>\n`;
    });

    xml += `    <version>58.0</version>
</Package>`;

    return xml;
  }

  /**
   * Escape XML special characters
   */
  escapeXML(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  /**
   * Finalize ZIP and generate blob
   */
  async generateBlob() {
    try {
      if (!this.zip) {
        throw new Error('ZIP not initialized');
      }

      logger.debug('Finalizing ZIP file');

      // Add package.xml
      const packageXML = this.generatePackageXML();
      this.zip.file(CONFIG.ZIP.PACKAGE_XML_PATH, packageXML);
      logger.debug('package.xml added to ZIP');

      // Generate ZIP blob with standard compression
      const blob = await this.zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: {
          level: CONFIG.ZIP.COMPRESSION_LEVEL,
        },
      });

      logger.info('ZIP blob generated', { 
        size: blob.size,
        componentCount: this.components.length 
      });

      return blob;
    } catch (error) {
      logger.error('Error generating ZIP blob', error);
      throw error;
    }
  }

  /**
   * Get ZIP file size estimate
   */
  async getSizeEstimate() {
    if (!this.zip) {
      return 0;
    }

    try {
      const blob = await this.generateBlob();
      return blob.size;
    } catch (error) {
      logger.debug('Error estimating ZIP size', error);
      return 0;
    }
  }

  /**
   * Reset ZIP creator
   */
  reset() {
    this.zip = null;
    this.components = [];
    logger.debug('ZIP creator reset');
  }
}

// Create singleton instance (use var for global scope)
var zipCreator = new ZipCreator();

// Also assign to self for explicit access
self.zipCreator = zipCreator;

