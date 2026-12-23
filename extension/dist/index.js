// lceda-preflight 嘉立创EDA专业版扩展入口：打开/关闭「叠层与阻抗规划」面板。
// 面板内容在 iframe/index.html：读取当前 PCB 的真实叠层、走线与过孔，按板厂工艺能力反算阻抗并定位图元。
var FRAME_ID = 'lceda-plan-panel';

async function openPreflightPanel() {
  // 根据当前 EDA 窗口可视宽高自适应面板尺寸，兼容 1366×768 等小屏笔记本而不挤出右侧按钮
  var iw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1600;
  var ih = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 1000;
  var w = Math.min(1360, Math.max(960, iw - 120));
  var h = Math.min(840, Math.max(600, ih - 100));
  try {
    if (eda.sys_IFrame.isIFrameAlreadyExist && await eda.sys_IFrame.isIFrameAlreadyExist(FRAME_ID)) {
      if (await eda.sys_IFrame.showIFrame(FRAME_ID)) return true;
    }
  } catch (err0) {
    // 存在性探测失败时继续走 openIFrame
  }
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
