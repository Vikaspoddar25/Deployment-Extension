/**
 * Verbose logging utility for debugging and error tracking
 */

// Use var for global scope in service worker
var LOG_LEVELS = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3
};

class Logger {
  constructor() {
    this.logLevel = LOG_LEVELS.DEBUG; // Verbose logging by default
    this.logs = [];
    this.maxStoredLogs = 1000;
  }

  /**
   * Format timestamp for log entries
   */
  getTimestamp() {
    return new Date().toISOString();
  }

  /**
   * Format log message with context
   */
  formatMessage(level, message, context = {}) {
    const timestamp = this.getTimestamp();
    const contextStr = Object.keys(context).length > 0 
      ? ` | Context: ${JSON.stringify(context)}` 
      : '';
    return `[${timestamp}] [${level}] ${message}${contextStr}`;
  }

  /**
   * Store log in memory (for troubleshooting)
   */
  storeLog(level, message, context) {
    this.logs.push({
      timestamp: this.getTimestamp(),
      level,
      message,
      context
    });

    // Keep only last N logs
    if (this.logs.length > this.maxStoredLogs) {
      this.logs.shift();
    }
  }

  /**
   * Debug level logging
   */
  debug(message, context = {}) {
    if (this.logLevel <= LOG_LEVELS.DEBUG) {
      const formatted = this.formatMessage('DEBUG', message, context);
      console.debug(formatted);
      this.storeLog('DEBUG', message, context);
    }
  }

  /**
   * Info level logging
   */
  info(message, context = {}) {
    if (this.logLevel <= LOG_LEVELS.INFO) {
      const formatted = this.formatMessage('INFO', message, context);
      console.info(formatted);
      this.storeLog('INFO', message, context);
    }
  }

  /**
   * Warning level logging (uses console.log to avoid yellow warnings)
   */
  warn(message, context = {}) {
    if (this.logLevel <= LOG_LEVELS.WARN) {
      const formatted = this.formatMessage('WARN', message, context);
      console.log(formatted);
      this.storeLog('WARN', message, context);
    }
  }

  /**
   * Error level logging
   */
  error(message, error = null, context = {}) {
    if (this.logLevel <= LOG_LEVELS.ERROR) {
      const errorContext = {
        ...context,
        error: error ? {
          message: error.message,
          stack: error.stack,
          name: error.name
        } : null
      };
      const formatted = this.formatMessage('ERROR', message, errorContext);
      console.error(formatted);
      if (error) {
        console.error(error);
      }
      this.storeLog('ERROR', message, errorContext);
    }
  }

  /**
   * Get stored logs
   */
  getLogs(level = null, limit = null) {
    let filtered = this.logs;
    
    if (level) {
      filtered = filtered.filter(log => log.level === level);
    }
    
    if (limit) {
      filtered = filtered.slice(-limit);
    }
    
    return filtered;
  }

  /**
   * Clear stored logs
   */
  clearLogs() {
    this.logs = [];
  }

  /**
   * Export logs for troubleshooting
   */
  exportLogs() {
    return JSON.stringify(this.logs, null, 2);
  }

  /**
   * Set log level
   */
  setLogLevel(level) {
    if (typeof level === 'string') {
      this.logLevel = LOG_LEVELS[level.toUpperCase()] || LOG_LEVELS.DEBUG;
    } else {
      this.logLevel = level;
    }
  }
}

// Create singleton instance (use var for global scope)
var logger = new Logger();

// Also assign to self for explicit access
self.logger = logger;

