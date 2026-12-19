const editorDialog = document.querySelector('#logoEditorDialog');
const editorCanvas = document.querySelector('#logoEditorCanvas');
const brushInput = document.querySelector('#brushSize');
let baseCanvas;
let maskCanvas;
let drawing = false;
let maskHasContent = false;
let applyCallback = null;
let lamaSessionPromise = null;

function loadEditorImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = dataUrl;
  });
}

function redrawEditor() {
  const context = editorCanvas.getContext('2d');
  context.clearRect(0, 0, editorCanvas.width, editorCanvas.height);
  context.drawImage(baseCanvas, 0, 0);
  context.drawImage(maskCanvas, 0, 0);
}

window.openLogoEditor = async ({ dataUrl, onApply }) => {
  applyCallback = onApply;
  const image = await loadEditorImage(dataUrl);
  const scale = Math.min(1, 700 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.round(image.naturalWidth * scale);
  const height = Math.round(image.naturalHeight * scale);
  baseCanvas = document.createElement('canvas');
  maskCanvas = document.createElement('canvas');
  baseCanvas.width = maskCanvas.width = editorCanvas.width = width;
  baseCanvas.height = maskCanvas.height = editorCanvas.height = height;
  baseCanvas.getContext('2d').drawImage(image, 0, 0, width, height);
  maskCanvas.getContext('2d').clearRect(0, 0, width, height);
  maskHasContent = false;
  redrawEditor();
  document.querySelector('#logoEditorStatus').textContent = '涂抹需要移除的区域，可多次涂抹。';
  editorDialog.showModal();
};

document.querySelector('#closeLogoEditor').addEventListener('click', () => editorDialog.close());
brushInput.addEventListener('input', () => document.querySelector('#brushSizeValue').textContent = `${brushInput.value} px`);

function paintLogoMask(event) {
  const rect = editorCanvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * editorCanvas.width / rect.width;
  const y = (event.clientY - rect.top) * editorCanvas.height / rect.height;
  const radius = Number(brushInput.value) * editorCanvas.width / rect.width / 2;
  const context = maskCanvas.getContext('2d');
  context.fillStyle = 'rgba(225, 58, 58, .65)';
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
  maskHasContent = true;
  redrawEditor();
}

editorCanvas.addEventListener('pointerdown', (event) => {
  drawing = true;
  editorCanvas.setPointerCapture(event.pointerId);
  paintLogoMask(event);
});
editorCanvas.addEventListener('pointermove', (event) => {
  if (drawing) paintLogoMask(event);
});
editorCanvas.addEventListener('pointerup', () => drawing = false);
editorCanvas.addEventListener('pointercancel', () => drawing = false);
document.querySelector('#clearLogoMask').addEventListener('click', () => {
  maskCanvas.getContext('2d').clearRect(0, 0, maskCanvas.width, maskCanvas.height);
  maskHasContent = false;
  redrawEditor();
});

async function getLamaSession() {
  if (!lamaSessionPromise) {
    lamaSessionPromise = (async () => {
      const ort = await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/+esm');
      const response = await fetch('https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx');
      if (!response.ok) throw new Error('AI 修复模型下载失败');
      const model = await response.arrayBuffer();
      return ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    })();
  }
  return lamaSessionPromise;
}

async function runLogoRepair() {
  const ort = await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/+esm');
  const session = await getLamaSession();
  const imageCanvas = document.createElement('canvas');
  const modelMaskCanvas = document.createElement('canvas');
  imageCanvas.width = imageCanvas.height = modelMaskCanvas.width = modelMaskCanvas.height = 512;
  const imageContext = imageCanvas.getContext('2d');
  imageContext.drawImage(baseCanvas, 0, 0, 512, 512);
  modelMaskCanvas.getContext('2d').drawImage(maskCanvas, 0, 0, 512, 512);
  const sourcePixels = imageContext.getImageData(0, 0, 512, 512).data;
  const maskPixels = modelMaskCanvas.getContext('2d').getImageData(0, 0, 512, 512).data;
  const pixelCount = 512 * 512;
  const imageTensor = new Float32Array(pixelCount * 3);
  const maskTensor = new Float32Array(pixelCount);
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    const source = pixel * 4;
    imageTensor[pixel] = sourcePixels[source] / 255;
    imageTensor[pixelCount + pixel] = sourcePixels[source + 1] / 255;
    imageTensor[pixelCount * 2 + pixel] = sourcePixels[source + 2] / 255;
    maskTensor[pixel] = maskPixels[source + 3] > 10 ? 1 : 0;
  }
  const results = await session.run({
    image: new ort.Tensor('float32', imageTensor, [1, 3, 512, 512]),
    mask: new ort.Tensor('float32', maskTensor, [1, 1, 512, 512])
  });
  const output = results[session.outputNames[0]].data;
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    if (!maskTensor[pixel]) continue;
    const target = pixel * 4;
    sourcePixels[target] = Math.max(0, Math.min(255, output[pixel]));
    sourcePixels[target + 1] = Math.max(0, Math.min(255, output[pixelCount + pixel]));
    sourcePixels[target + 2] = Math.max(0, Math.min(255, output[pixelCount * 2 + pixel]));
    sourcePixels[target + 3] = 255;
  }
  imageContext.putImageData(new ImageData(sourcePixels, 512, 512), 0, 0);
  return imageCanvas.toDataURL('image/png');
}

document.querySelector('#applyLogoRepair').addEventListener('click', async () => {
  if (!maskHasContent) {
    document.querySelector('#logoEditorStatus').textContent = '请先用画笔涂抹商标或 Logo。';
    return;
  }
  const button = document.querySelector('#applyLogoRepair');
  const status = document.querySelector('#logoEditorStatus');
  button.disabled = true;
  try {
    status.textContent = '首次修复需下载约 208MB 的本地 AI 模型，请保持页面开启。';
    const repaired = await runLogoRepair();
    status.textContent = '正在更新报价预览和下载文件…';
    if (applyCallback) await applyCallback(repaired);
    editorDialog.close();
    if (typeof showToast === 'function') showToast('商标区域已修复并更新');
  } catch (error) {
    status.textContent = error.message || 'AI 修复失败，请重试。';
  } finally {
    button.disabled = false;
  }
});
