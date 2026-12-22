function screenCoordinates(bounds) {
  const x = Number(bounds?.x) || 0;
  const y = Number(bounds?.y) || 0;
  const width = Math.max(1, Math.round(Number(bounds?.width) || 1));
  const height = Math.max(1, Math.round(Number(bounds?.height) || 1));
  return (xNorm, yNorm) => {
    const nx = Math.max(0, Math.min(1000, Number(xNorm) || 0)) / 1000;
    const ny = Math.max(0, Math.min(1000, Number(yNorm) || 0)) / 1000;
    return {
      x: x + Math.min(width - 1, Math.round(nx * width)),
      y: y + Math.min(height - 1, Math.round(ny * height)),
      width,
      height,
    };
  };
}

function portalFrameDataUrl(frame, nativeImage) {
  const width = Number(frame?.width);
  const height = Number(frame?.height);
  const pixels = frame?.image;
  if (frame?.format !== "BGRA" || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || !Buffer.isBuffer(pixels) || pixels.length < width * height * 4) {
    throw new Error("The desktop portal returned an invalid screen image.");
  }
  if (typeof nativeImage?.createFromBitmap !== "function") {
    throw new Error("Screen image conversion is unavailable in this desktop build.");
  }
  const png = nativeImage.createFromBitmap(pixels.subarray(0, width * height * 4), {
    width,
    height,
    scaleFactor: 1,
  }).toPNG();
  return `data:image/png;base64,${png.toString("base64")}`;
}

module.exports = { screenCoordinates, portalFrameDataUrl };
