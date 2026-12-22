// lceda-preflight 嘉立创EDA专业版扩展入口：打开/关闭体检面板。
// 面板内容在 iframe/index.html 中，直接读取当前工程网表与图纸并在编辑器内定位。
var FRAME_ID = 'lceda-preflight-panel';

async function openPreflightPanel() {
  var w = 1320, h = 820;
  try {
    var opened = await eda.sys_IFrame.openIFrame('/iframe/index.html', w, h, FRAME_ID, {
      title: '投板前体检 · lceda-preflight',
      minimizeButton: true,
      maximizeButton: true,
      grayscaleMask: false
    });
    if (opened) return true;
  } catch (err) {
    // 面板可能已存在（隐藏状态），继续尝试显示
  }
  try {
    if (await eda.sys_IFrame.showIFrame(FRAME_ID)) return true;
  } catch (err2) {
    // 忽略，走错误提示
  }
  try {
    eda.sys_ToastMessage.showError('打开体检面板失败，请从 高级 → 投板前体检 重试');
  } catch (e) {
    // 忽略提示失败
  }
  return false;
}

async function closePreflightPanel() {
  try {
    return await eda.sys_IFrame.closeIFrame(FRAME_ID);
  } catch (err) {
    return false;
  }
}

var edaEsbuildExportName = {
  openPreflightPanel: openPreflightPanel,
  closePreflightPanel: closePreflightPanel
};
if (typeof globalThis !== 'undefined') globalThis.edaEsbuildExportName = edaEsbuildExportName;
