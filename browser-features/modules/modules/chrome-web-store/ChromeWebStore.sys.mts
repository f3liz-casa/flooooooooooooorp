/* -*- indent-tabs-mode: nil; js-indent-level: 2 -*-
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Chrome Web Store Extension Support Module
 *
 * This module provides functionality to install Chrome extensions from
 * the Chrome Web Store in Floorp. It handles:
 * - CRX file parsing (CRX2 and CRX3 formats)
 * - Manifest transformation (Chrome → Firefox compatible)
 * - Code validation for compatibility
 * - DNR rules sanitization
 * - XPI file generation
 */

// =============================================================================
// Type Exports
// =============================================================================

export type {
  ActionDefinition,
  AddonInstall,
  // AddonManager types
  AddonInstallListener,
  BrowserSpecificSettings,
  ChromeManifest,
  // Manifest types
  ChromeManifestBackground,
  ChromeManifestContentScript,
  ConversionOptions,
  ConversionResult,
  CRXConverterModule,
  // Core types
  CRXHeader,
  DeclarativeNetRequestConfig,
  // DNR types
  DNRRule,
  DNRRuleAction,
  DNRRuleCondition,
  ExtensionMetadata,
  GeckoAddonManager,
  GeckoSpecificSettings,
  InstallRequest,
  InstallResult,
  MutableExtensionMetadata,
  nsIFile,
  TransformOptions,
  ValidationError,
  // Validation types
  ValidationResult,
  ValidationWarning,
  WebAccessibleResourceEntry,
  // Internal types
  ZipEntry,
} from "./types.ts";

// Error types
export { CWSError, CWSErrorCode } from "./types.ts";

// =============================================================================
// Constants
// =============================================================================

export {
  // HTTP
  CHROME_USER_AGENT,
  CRX2_VERSION,
  CRX3_VERSION,
  CRX_ACCEPT_HEADER,
  // Download URLs
  CRX_DOWNLOAD_URLS,
  // CRX format constants
  CRX_MAGIC,
  CRX_VERSIONS,
  CWS_BASE_URLS,
  // URL patterns
  CWS_URL_PATTERNS,
  DOWNLOAD_TIMEOUT_MS,
  EXTENSION_ID_SUFFIX,
  extractExtensionId,
  // Gecko compatibility
  GECKO_MIN_VERSION,
  generateFirefoxId,
  INSTALL_TIMEOUT_MS, // Utility functions
  isChromeWebStoreUrl,
  isOptionalPermissionAllowed,
  isPermissionSupported,
  // Limits
  MAX_CRX_SIZE,
  MAX_FILE_SIZE,
  // Validation
  UNSUPPORTED_CODE_PATTERNS,
  UNSUPPORTED_OPTIONAL_PERMISSIONS,
  // Permissions
  UNSUPPORTED_PERMISSIONS,
  // Types
  type UnsupportedCodePattern,
  ZIP_SIGNATURE,
} from "./Constants.sys.mts";

// =============================================================================
// CRX Parsing
// =============================================================================

export {
  extractZipFromCRX,
  isValidCRX,
  parseCRXHeader,
} from "./CRXParser.sys.mts";

// =============================================================================
// CRX Conversion
// =============================================================================

export { CRXConverter, CRXConverterClass } from "./CRXConverter.sys.mts";

// =============================================================================
// Manifest Transformation
// =============================================================================

export {
  checkCompatibility,
  extractApiPermissions,
  extractHostPermissions,
  getFirefoxExtensionId,
  transformManifest,
  transformManifestFull,
  validateManifest,
} from "./ManifestTransformer.sys.mts";

// =============================================================================
// Code Validation
// =============================================================================

export {
  getValidationSummary,
  isJavaScriptFile,
  mightContainUnsupportedPatterns,
  validateMultipleFiles,
  validateSourceCode,
  validateSourceCodeFull,
} from "./CodeValidator.sys.mts";

// =============================================================================
// DNR Transformation
// =============================================================================

export {
  countInvalidDomains,
  sanitizeDNRRules,
  validateDNRRule,
} from "./DNRTransformer.sys.mts";

// =============================================================================
// File Utilities
// =============================================================================

export {
  createInputStream,
  createInputStreamFromString,
  createTempFile,
  createUniqueTempFile,
  ensureFileRemoved,
  fileExists,
  getFileSize,
  readFileToArrayBuffer,
  readFileToArrayBufferAsync,
  readInputStream,
  readInputStreamToBuffer,
  safeRemoveFile,
  safeRemoveFiles,
  writeArrayBufferToFile,
  writeArrayBufferToFileAsync,
} from "./FileUtils.sys.mts";

// =============================================================================
// ZIP Utilities
// =============================================================================

export {
  addZipEntry,
  addZipEntryFromJSON,
  addZipEntryFromString,
  // Writing
  createXpiFromCrx,
  createZipWriter,
  // Utilities
  getEntryExtension,
  isJavaScriptEntry,
  isJSONEntry,
  listZipEntries,
  // Reading
  openZipReader,
  openZipReaderFromBuffer,
  readAllZipEntries,
  readManifestFromZip,
  writeManifestToZip,
  zipHasEntry,
} from "./ZipUtils.sys.mts";
