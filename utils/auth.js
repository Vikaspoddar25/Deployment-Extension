/**
 * Authentication handling for Salesforce
 * Supports session-based auth (primary) and OAuth fallback
 */

// Globals are set by importScripts - CONFIG and logger available from previous scripts

class AuthHandler {
  constructor() {
    this.sessionCacheByDomain = {}; // keyed by domain for multi-org support
    this.cacheTimeout = CONFIG.AUTH.SESSION_CACHE_TIMEOUT;
  }

  /**
   * Get Salesforce session cookie
   */
  async getSessionCookie(url) {
    try {
      const domain = new URL(url).hostname;
      logger.debug('Getting session cookie', { domain });

      // Try multiple cookie names that Salesforce might use
      const cookieNames = [
        'sid',           // Standard session ID
        'sid_oauth',     // OAuth session ID
        'sid_Client',    // Client session ID
        'sid_Api',       // API session ID
        'sid_Login',     // Login session ID
      ];

      // Get all cookies for the domain
      const allCookies = await chrome.cookies.getAll({ domain: domain });
      logger.debug('All cookies found', { count: allCookies.length, domain });

      // Try each cookie name
      for (const cookieName of cookieNames) {
        const cookies = allCookies.filter(c => c.name === cookieName || c.name.startsWith(cookieName + '_'));
        
        if (cookies && cookies.length > 0) {
          // Prefer non-expired cookies
          const validCookies = cookies.filter(c => !c.expirationDate || c.expirationDate > Date.now() / 1000);
          const sessionCookie = validCookies[0] || cookies[0];
          
          if (sessionCookie && sessionCookie.value && sessionCookie.value.length > 10) {
            logger.debug('Session cookie found', { 
              name: sessionCookie.name,
              domain: sessionCookie.domain,
              secure: sessionCookie.secure,
              valueLength: sessionCookie.value.length
            });
            return sessionCookie;
          }
        }
      }

      // Also check for any cookie with 'sid' in the name
      const sidCookies = allCookies.filter(c => 
        c.name.toLowerCase().includes('sid') && 
        c.value && 
        c.value.length > 10 &&
        (!c.expirationDate || c.expirationDate > Date.now() / 1000)
      );

      if (sidCookies.length > 0) {
        logger.debug('Found sid-like cookie', { name: sidCookies[0].name });
        return sidCookies[0];
      }

      logger.debug('No session cookie found', { domain, cookieNames });
      return null;
    } catch (error) {
      logger.error('Error getting session cookie', error, { url });
      return null;
    }
  }

  /**
   * Extract server URL from cookies
   */
  async getServerUrl(url) {
    try {
      const domain = new URL(url).hostname;
      
      // Try to get server URL from cookies
      const cookies = await chrome.cookies.getAll({ domain: domain });
      const serverCookie = cookies.find(c => c.name === 'com.salesforce.servers');
      
      if (serverCookie && serverCookie.value) {
        const servers = JSON.parse(decodeURIComponent(serverCookie.value));
        if (servers && servers.length > 0) {
          return servers[0];
        }
      }

      // Fallback: construct from current URL
      const urlObj = new URL(url);
      return `${urlObj.protocol}//${urlObj.host}`;
    } catch (error) {
      logger.error('Error getting server URL', error, { url });
      const urlObj = new URL(url);
      return `${urlObj.protocol}//${urlObj.host}`;
    }
  }

  /**
   * Validate session by making a test API call
   */
  async validateSession(sessionId, serverUrl) {
    try {
      logger.debug('Validating session', { serverUrl });

      const testUrl = `${serverUrl}${CONFIG.API.VERSION_ENDPOINT}`;
      const response = await fetch(testUrl, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${sessionId}`,
          'Content-Type': 'application/json',
        },
      });

      if (response.ok) {
        const data = await response.json();
        logger.info('Session validated successfully', { 
          versions: data.versions?.length || 0 
        });
        return {
          valid: true,
          apiVersions: data.versions || [],
        };
      } else if (response.status === 401) {
        logger.debug('Session validation failed - unauthorized', { status: response.status });
        return { valid: false, reason: 'unauthorized' };
      } else {
        logger.debug('Session validation failed', { status: response.status });
        return { valid: false, reason: 'api_error' };
      }
    } catch (error) {
      logger.error('Error validating session', error);
      return { valid: false, reason: 'network_error' };
    }
  }

  /**
   * Extract session ID from page (fallback method)
   */
  async extractSessionFromPage(tabId) {
    try {
      if (!tabId) return null;

      // Inject script to extract session from page
      const results = await chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: () => {
          // Try to get session from various places in the page
          const sessionSources = [];
          
          // Check window object
          if (window.sid) sessionSources.push(window.sid);
          if (window.SID) sessionSources.push(window.SID);
          if (window.sessionId) sessionSources.push(window.sessionId);
          
          // Check localStorage
          try {
            const localSid = localStorage.getItem('sid') || localStorage.getItem('sessionId');
            if (localSid) sessionSources.push(localSid);
          } catch (e) {}
          
          // Check cookies in document
          const cookies = document.cookie.split(';');
          for (const cookie of cookies) {
            const [name, value] = cookie.trim().split('=');
            if (name && name.toLowerCase().includes('sid') && value && value.length > 10) {
              sessionSources.push(value);
            }
          }
          
          // Check meta tags
          const metaTags = document.querySelectorAll('meta[name*="sid"], meta[name*="session"]');
          for (const meta of metaTags) {
            if (meta.content) sessionSources.push(meta.content);
          }
          
          return sessionSources.length > 0 ? sessionSources[0] : null;
        }
      });

      if (results && results[0] && results[0].result) {
        logger.debug('Session extracted from page', { found: !!results[0].result });
        return results[0].result;
      }

      return null;
    } catch (error) {
      logger.debug('Could not extract session from page', error);
      return null;
    }
  }

  /**
   * Get authenticated session (primary method: cookies + API validation)
   */
  async getAuthenticatedSession(url, tabId = null) {
    try {
      // Check cache first (keyed by domain)
      const domain = new URL(url).hostname;
      const cached = this.sessionCacheByDomain[domain];
      if (cached && (Date.now() - cached.time) < this.cacheTimeout) {
        logger.debug('Using cached session', { domain });
        return cached.session;
      }

      logger.debug('Getting authenticated session', { url, tabId });

      // Step 1: Get session cookie
      let sessionCookie = await this.getSessionCookie(url);
      let sessionId = sessionCookie?.value;

      // Step 2: If no cookie, try to extract from page
      if (!sessionId && tabId) {
        logger.debug('Trying to extract session from page');
        sessionId = await this.extractSessionFromPage(tabId);
        if (sessionId) {
          sessionCookie = { value: sessionId, domain: new URL(url).hostname };
        }
      }

      if (!sessionId || !sessionCookie) {
        logger.debug('No session found in cookies or page', { url });
        return { authenticated: false, method: 'session', reason: 'no_cookie' };
      }

      // Step 3: Get server URL
      const serverUrl = await this.getServerUrl(url);
      logger.debug('Server URL determined', { serverUrl });

      // Step 4: Validate session with API call
      const validation = await this.validateSession(sessionId, serverUrl);
      if (!validation.valid) {
        logger.debug('Session validation failed', { reason: validation.reason });
        return { 
          authenticated: false, 
          method: 'session', 
          reason: validation.reason 
        };
      }

      // Cache the session (keyed by domain)
      const sessionInfo = {
        authenticated: true,
        method: 'session',
        sessionId: sessionId,
        serverUrl: serverUrl,
        apiVersions: validation.apiVersions,
      };

      this.sessionCacheByDomain[domain] = { session: sessionInfo, time: Date.now() };

      logger.info('Session authenticated successfully', { 
        method: 'session',
        serverUrl,
        sessionIdLength: sessionId.length
      });

      return sessionInfo;
    } catch (error) {
      logger.error('Error getting authenticated session', error, { url });
      return { authenticated: false, method: 'session', reason: 'error' };
    }
  }

  /**
   * Get OAuth tokens from storage
   */
  async getOAuthTokens() {
    try {
      const result = await chrome.storage.local.get(CONFIG.AUTH.TOKEN_STORAGE_KEY);
      if (result[CONFIG.AUTH.TOKEN_STORAGE_KEY]) {
        logger.debug('OAuth tokens found in storage');
        return result[CONFIG.AUTH.TOKEN_STORAGE_KEY];
      }
      return null;
    } catch (error) {
      logger.error('Error getting OAuth tokens', error);
      return null;
    }
  }

  /**
   * Store OAuth tokens
   */
  async storeOAuthTokens(tokens) {
    try {
      await chrome.storage.local.set({
        [CONFIG.AUTH.TOKEN_STORAGE_KEY]: tokens
      });
      logger.debug('OAuth tokens stored');
    } catch (error) {
      logger.error('Error storing OAuth tokens', error);
      throw error;
    }
  }

  /**
   * Clear OAuth tokens
   */
  async clearOAuthTokens() {
    try {
      await chrome.storage.local.remove(CONFIG.AUTH.TOKEN_STORAGE_KEY);
      logger.debug('OAuth tokens cleared');
    } catch (error) {
      logger.error('Error clearing OAuth tokens', error);
    }
  }

  /**
   * Initiate OAuth flow (on-demand)
   */
  async initiateOAuthFlow(clientId, redirectUri = null) {
    try {
      logger.info('Initiating OAuth flow', { clientId });

      if (!clientId) {
        throw new Error('OAuth client ID is required');
      }

      const redirect = redirectUri || CONFIG.AUTH.OAUTH_REDIRECT_URI;
      const authUrl = `https://login.salesforce.com/services/oauth2/authorize?` +
        `response_type=code&` +
        `client_id=${encodeURIComponent(clientId)}&` +
        `redirect_uri=${encodeURIComponent(redirect)}&` +
        `scope=api%20refresh_token`;

      // Open OAuth flow in a new tab
      const tab = await chrome.tabs.create({ url: authUrl });
      
      return {
        success: true,
        tabId: tab.id,
        authUrl: authUrl,
      };
    } catch (error) {
      logger.error('Error initiating OAuth flow', error);
      throw error;
    }
  }

  /**
   * Get authentication headers for API calls
   */
  getAuthHeaders(sessionInfo) {
    if (!sessionInfo || !sessionInfo.authenticated) {
      throw new Error('No authenticated session');
    }

    if (sessionInfo.method === 'session') {
      return {
        'Authorization': `Bearer ${sessionInfo.sessionId}`,
        'Content-Type': 'application/json',
      };
    } else if (sessionInfo.method === 'oauth') {
      return {
        'Authorization': `Bearer ${sessionInfo.accessToken}`,
        'Content-Type': 'application/json',
      };
    }

    throw new Error('Unknown authentication method');
  }

  /**
   * Clear session cache
   */
  clearCache(domain = null) {
    if (domain) {
      delete this.sessionCacheByDomain[domain];
      logger.debug('Session cache cleared for domain', { domain });
    } else {
      this.sessionCacheByDomain = {};
      logger.debug('All session caches cleared');
    }
  }
}

// Create singleton instance (use var for global scope)
var authHandler = new AuthHandler();

// Also assign to self for explicit access
self.authHandler = authHandler;

