const crypto = require("crypto");

// Supported magic byte signatures
function detectMagicBytes(buffer) {
  if (!buffer || buffer.length < 12) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4E &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0D &&
    buffer[5] === 0x0A &&
    buffer[6] === 0x1A &&
    buffer[7] === 0x0A
  ) {
    return { format: "png", mime: "image/png" };
  }

  // JPEG: FF D8 FF
  if (
    buffer[0] === 0xFF &&
    buffer[1] === 0xD8 &&
    buffer[2] === 0xFF
  ) {
    return { format: "jpg", mime: "image/jpeg" };
  }

  // WEBP: 'RIFF' .... 'WEBP'
  if (
    buffer.slice(0, 4).toString("ascii") === "RIFF" &&
    buffer.slice(8, 12).toString("ascii") === "WEBP"
  ) {
    return { format: "webp", mime: "image/webp" };
  }

  return null;
}

module.exports = async function uploadImageHandler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  try {
    let fileBuffer = null;
    let declaredContentType = req.headers["content-type"] || "";

    // Support both raw binary stream and Base64 JSON payload
    if (Buffer.isBuffer(req.body)) {
      fileBuffer = req.body;
    } else if (req.body && typeof req.body === "object") {
      if (req.body.dataUrl && typeof req.body.dataUrl === "string") {
        const matches = req.body.dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (matches) {
          declaredContentType = matches[1];
          fileBuffer = Buffer.from(matches[2], "base64");
        }
      } else if (req.body.imageBase64 && typeof req.body.imageBase64 === "string") {
        fileBuffer = Buffer.from(req.body.imageBase64, "base64");
      }
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No file data received or invalid payload format."
      });
    }

    // 1. File Size Validation (Max 5MB)
    const MAX_SIZE = 5 * 1024 * 1024;
    if (fileBuffer.length > MAX_SIZE) {
      return res.status(413).json({
        success: false,
        message: "File exceeds maximum permitted size of 5MB."
      });
    }

    // 2. Strict Magic-Byte Inspection (Independent of client Content-Type header)
    const verified = detectMagicBytes(fileBuffer);
    if (!verified) {
      return res.status(400).json({
        success: false,
        message: "File rejected: file signature (magic bytes) does not match permitted image formats (JPEG, PNG, WEBP).",
        declaredContentType: declaredContentType || "unknown"
      });
    }

    // 3. Cryptographically secure randomized filename (prevents directory traversal and overwrites)
    const randomId = crypto.randomUUID();
    const safeFilename = `prod_${randomId}.${verified.format}`;

    return res.status(200).json({
      success: true,
      message: "Image verified successfully via magic bytes",
      filename: safeFilename,
      verifiedMime: verified.mime,
      sizeBytes: fileBuffer.length
    });

  } catch (error) {
    console.error("[SECURITY/UPLOAD]", error.message);
    return res.status(500).json({
      success: false,
      message: "An internal error occurred while processing the upload."
    });
  }
};

module.exports.detectMagicBytes = detectMagicBytes;
