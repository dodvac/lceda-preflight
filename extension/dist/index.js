// lceda-preflight 嘉立创EDA专业版扩展入口：打开/关闭「叠层与阻抗规划」面板。
// 面板内容在 iframe/index.html：读取当前 PCB 的真实叠层、走线与过孔，按板厂工艺能力反算阻抗并定位图元。
var FRAME_ID = 'lceda-plan-panel';

async function openPreflightPanel() {
  var w = 1300, h = 820;
  try {
    var opened = await eda.sys_IFrame.openIFrame('/iframe/index.html', w, h, FRAME_ID, {
      title: '叠层与阻抗规划 · lceda-preflight',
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
    eda.sys_ToastMessage.showError('打开规划面板失败，请从 高级 → 叠层与阻抗规划 重试');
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
