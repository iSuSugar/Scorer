const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'unpackage', 'dist', 'dev', 'mp-weixin')
const wxCloudEnv = 'cloud1-4gj9n58uc97f2f67'

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

function patchProjectConfig() {
  const file = path.join(dist, 'project.config.json')
  const config = readJson(file)
  config.setting = config.setting || {}
  config.setting.ignoreDevUnusedFiles = false
  config.setting.ignoreUploadUnusedFiles = false
  config.cloudfunctionRoot = 'cloudfunctions/'
  config.libVersion = '3.16.1'
  config.appid = 'wx4988123d475ff65c'
  writeJson(file, config)
}

function patchPrivateProjectConfig() {
  const file = path.join(dist, 'project.private.config.json')
  const config = fs.existsSync(file) ? readJson(file) : {}
  config.libVersion = '3.16.1'
  config.setting = config.setting || {}
  config.setting.ignoreDevUnusedFiles = false
  config.setting.ignoreUploadUnusedFiles = false
  writeJson(file, config)
}

function patchAppJson() {
  const file = path.join(dist, 'app.json')
  const appJson = {
    pages: [
      'pages/index/index',
      'pages/room/room',
      'pages/settlement/settlement'
    ],
    window: {
      navigationBarTextStyle: 'black',
      navigationBarTitleText: '\u6253\u724c\u8ba1\u5206\u5668',
      navigationBarBackgroundColor: '#F8F8F8',
      backgroundColor: '#F8F8F8'
    },
    usingComponents: {}
  }
  writeJson(file, appJson)
}

function patchVendorSocketCode() {
  const file = path.join(dist, 'common', 'vendor.js')
  if (!fs.existsSync(file)) return
  const source = fs.readFileSync(file, 'utf8')
  const patched = source.replace(/code:\s*1006/g, 'code: 1000')
  fs.writeFileSync(file, patched, 'utf8')
}

function patchCloudService() {
  const file = path.join(dist, 'services', 'cloudService.js')
  if (!fs.existsSync(file)) return
  const source = `"use strict";
const common_vendor = require("../common/vendor.js");
let wxCloudInitialized = false;
const WX_CLOUD_ENV = "${wxCloudEnv}";
const CLOUD_CALL_TIMEOUT = 10000;
function callCloudFunction(name = null, data = null) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("cloud function timeout: " + name + ". Check env, upload status and database collections."));
    }, CLOUD_CALL_TIMEOUT);
    function finishResolve(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    }
    function finishReject(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    }
    if (typeof common_vendor.wx$1 !== "undefined" && common_vendor.wx$1.cloud != null) {
      ensureWxCloudInitialized();
      common_vendor.wx$1.cloud.callFunction(new common_vendor.UTSJSONObject({
        name,
        data,
        success: (res = null) => {
          handleCloudResult(res.result, finishResolve, finishReject);
        },
        fail: (error = null) => {
          finishReject(new Error("cloud function failed: " + name + ". " + String(error.errMsg || error.message || error)));
        }
      }));
      return null;
    }
    if (typeof common_vendor.yr !== "undefined") {
      common_vendor.yr.callFunction({
        name,
        data,
        success: (res = null) => {
          handleCloudResult(res.result, finishResolve, finishReject);
        },
        fail: (error = null) => {
          finishReject(new Error("uniCloud function failed: " + name + ". " + String(error.errMsg || error.message || error)));
        }
      });
      return null;
    }
    finishReject(new Error("cloud function client is not configured"));
  });
}
function ensureWxCloudInitialized() {
  if (wxCloudInitialized) return null;
  common_vendor.wx$1.cloud.init(new common_vendor.UTSJSONObject({
    env: WX_CLOUD_ENV,
    traceUser: true
  }));
  wxCloudInitialized = true;
}
function handleCloudResult(result = null, resolve = null, reject = null) {
  if (result != null && result.ok === false) {
    reject(new Error(result.message || result.errorCode || "cloud function failed"));
    return null;
  }
  resolve(result);
}
function createClientRequestId(prefix = null) {
  const randomPart = Math.random().toString(36).substring(2, 10);
  return String(prefix || "req") + "_" + Date.now() + "_" + randomPart;
}
exports.callCloudFunction = callCloudFunction;
exports.createClientRequestId = createClientRequestId;
`
  fs.writeFileSync(file, source, 'utf8')
}

function syncCloudFunctions() {
  const source = path.join(root, 'cloudfunctions')
  const target = path.join(dist, 'cloudfunctions')
  if (!fs.existsSync(source)) return
  fs.rmSync(target, { recursive: true, force: true })
  fs.cpSync(source, target, { recursive: true })
}

patchProjectConfig()
patchPrivateProjectConfig()
patchAppJson()
patchVendorSocketCode()
patchCloudService()
syncCloudFunctions()

console.log('mp-weixin dist patched')
