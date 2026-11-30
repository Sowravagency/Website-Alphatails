const crypto = require("crypto");

/**
 * Supported magic byte signatures:
 * - PNG:  89 50 4E 47 0D 0A 1A 0A
 * - JPEG: FF D8 FF
 * - WEBP: 'RIFF' .... 'WEBP'
 * - AVIF: ftyp box containing 'avif' or 'avis'
 */
function detectMagicBytes(buffer) {
  if (!buffer || buffer.length < 12) {
    return null;
  }

  // 1. PNG: 89 50 4E 47 0D 0A 1A 0A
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

  // 2. JPEG: FF D8 FF
  if (
    buffer[0] === 0xFF &&
    buffer[1] === 0xD8 &&
    buffer[2] === 0xFF
  ) {
    return { format: "jpg", mime: "image/jpeg" };
  }

  // 3. WEBP: 'RIFF' .... 'WEBP'
  if (
    buffer.slice(0, 4).toString("ascii") === "RIFF" &&
    buffer.slice(8, 12).toString("ascii") === "WEBP"
  ) {
    return { format: "webp", mime: "image/webp" };
  }

  // 4. AVIF: ISOBMFF ftyp box with 'avif' or 'avis'
  if (buffer.slice(4, 8).toString("ascii") === "ftyp") {
    const majorBrand = buffer.slice(8, 12).toString("ascii");
    if (majorBrand === "avif" || majorBrand === "avis") {
      return { format: "avif", mime: "image/avif" };
    }
    const maxScan = Math.min(buffer.length, 36);
    for (let offset = 12; offset + 4 <= maxScan; offset += 4) {
      const compBrand = buffer.slice(offset, offset + 4).toString("ascii");
      if (compBrand === "avif" || compBrand === "avis") {
        return { format: "avif", mime: "image/avif" };
      }
    }
  }

  return null;
}

/**
 * Authenticate caller as verified administrator
 */
async function verifyAdminAuth(req) {
  const authHeader = req.headers["authorization"] || req.headers["x-admin-key"] || "";
  let token = "";

  if (authHeader.startsWith("Bearer ")) {
    token = authHeader.slice(7).trim();
  } else if (authHeader) {
    token = authHeader.trim();
  }

  if (!token && req.query && req.query.admin_token) {
    token = String(req.query.admin_token).trim();
  }

  if (!token) {
    return { authorized: false, reason: "MISSING_AUTHORIZATION_HEADER" };
  }

  // 1. Static Admin API Key check
  if (process.env.ADMIN_API_KEY && token === process.env.ADMIN_API_KEY) {
    return { authorized: true, user: { role: "admin", type: "api_key" } };
  }

  // 2. Supabase Service Role Key check
  if (
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
    token === process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return { authorized: true, user: { role: "admin", type: "service_role" } };
  }

  // 3. Supabase Auth Token verification
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

  if (supabaseUrl && serviceKey) {
    try {
      const { createClient } = require("@supabase/supabase-js");
      const supabase = createClient(supabaseUrl, serviceKey);

      const {
        data: { user },
        error: authError
      } = await supabase.auth.getUser(token);

      if (authError || !user) {
        return { authorized: false, reason: "INVALID_SUPABASE_TOKEN" };
      }

      // Check role in user metadata
      if (
        user.app_metadata?.role === "admin" ||
        user.user_metadata?.role === "admin"
      ) {
        return { authorized: true, user };
      }

      // Check role in customer_profiles table
      const { data: profile } = await supabase
        .from("customer_profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      if (profile?.role === "admin") {
        return { authorized: true, user: { ...user, role: "admin" } };
      }

      return { authorized: false, reason: "FORBIDDEN_NOT_ADMIN" };
    } catch (err) {
      console.error("[AUTH/ADMIN_VERIFY_ERROR]", err.message);
      return { authorized: false, reason: "AUTH_VERIFICATION_ERROR" };
    }
  }

  return { authorized: false, reason: "AUTH_PROVIDER_UNCONFIGURED" };
}

/**
 * Configure and instantiate Cloudflare R2 S3 Client
 */
function getR2Client() {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucketName = process.env.R2_BUCKET_NAME;

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
    return null;
  }

  // Reject placeholder values from template
  if (
    accountId.includes("your_") ||
    accessKeyId.includes("your_") ||
    secretAccessKey.includes("your_") ||
    bucketName.includes("your_")
  ) {
    return null;
  }

  const { S3Client } = require("@aws-sdk/client-s3");
  const s3Client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey
    }
  });

  return {
    client: s3Client,
    bucketName,
    accountId
  };
}

/**
 * Extract binary file buffer from request body or incoming stream
 */
async function extractFileBuffer(req) {
  if (Buffer.isBuffer(req.body)) {
    return req.body;
  }

  if (req.body && typeof req.body === "object") {
    if (req.body.dataUrl && typeof req.body.dataUrl === "string") {
      const matches = req.body.dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (matches) {
        return Buffer.from(matches[2], "base64");
      }
    }
    if (req.body.imageBase64 && typeof req.body.imageBase64 === "string") {
      return Buffer.from(req.body.imageBase64, "base64");
    }
  }

  if (typeof req.body === "string") {
    if (req.body.startsWith("data:")) {
      const matches = req.body.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (matches) {
        return Buffer.from(matches[2], "base64");
      }
    }
    try {
      const parsed = JSON.parse(req.body);
      if (parsed.dataUrl) {
        const matches = parsed.dataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (matches) return Buffer.from(matches[2], "base64");
      }
      if (parsed.imageBase64) {
        return Buffer.from(parsed.imageBase64, "base64");
      }
    } catch (_) {}
  }

  // Fallback: Read raw request stream if unparsed
  if (typeof req.on === "function" && req.readable) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let totalLength = 0;
      const MAX_STREAM_SIZE = 5 * 1024 * 1024;

      req.on("data", chunk => {
        chunks.push(chunk);
        totalLength += chunk.length;
        if (totalLength > MAX_STREAM_SIZE) {
          req.pause();
          resolve(Buffer.concat(chunks));
        }
      });
      req.on("end", () => {
        if (chunks.length > 0) {
          resolve(Buffer.concat(chunks));
        } else {
          resolve(null);
        }
      });
      req.on("error", reject);
    });
  }

  return null;
}

module.exports = async function uploadImageHandler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "METHOD_NOT_ALLOWED",
      message: "Method not allowed. Use POST."
    });
  }

  // 1. Authenticate caller as verified admin before accepting upload
  const authCheck = await verifyAdminAuth(req);
  if (!authCheck.authorized) {
    return res.status(401).json({
      ok: false,
      error: "UNAUTHORIZED_ADMIN_REQUIRED",
      message: "Administrator authorization required to upload images.",
      reason: authCheck.reason
    });
  }

  // 2. Validate R2 configuration
  const r2 = getR2Client();
  if (!r2) {
    console.error(
      "[R2/CONFIG] Cloudflare R2 credentials or bucket name not configured."
    );
    return res.status(503).json({
      ok: false,
      error: "R2_NOT_CONFIGURED",
      message: "Cloudflare R2 storage credentials or bucket name are not configured on server."
    });
  }

  try {
    // 3. Extract and validate file buffer
    const fileBuffer = await extractFileBuffer(req);

    if (!fileBuffer || fileBuffer.length === 0) {
      return res.status(400).json({
        ok: false,
        error: "EMPTY_PAYLOAD",
        message: "No image file data received or invalid payload format."
      });
    }

    // 4. Max file size 4MB (within Vercel 4.5MB limit)
    const MAX_FILE_SIZE = 4 * 1024 * 1024;
    if (fileBuffer.length > MAX_FILE_SIZE) {
      return res.status(413).json({
        ok: false,
        error: "FILE_TOO_LARGE",
        message: "File exceeds maximum permitted size of 4MB."
      });
    }

    // 5. Strict Magic-Byte Inspection (JPEG, PNG, WEBP, AVIF)
    const verified = detectMagicBytes(fileBuffer);
    if (!verified) {
      return res.status(400).json({
        ok: false,
        error: "INVALID_FILE_SIGNATURE",
        message: "File rejected: file signature does not match permitted image formats (JPEG, PNG, WEBP, AVIF)."
      });
    }

    // 6. Generate sanitized collision-proof key (no path traversal, crypto.randomUUID())
    const randomId = crypto.randomUUID();
    let folder = "uploads";
    const rawFolder =
      req.body?.folder ||
      req.headers["x-upload-folder"] ||
      (req.query && req.query.folder);

    if (typeof rawFolder === "string" && rawFolder.trim()) {
      const sanitizedFolder = rawFolder.trim().replace(/[^a-zA-Z0-9_-]/g, "");
      if (sanitizedFolder) {
        folder = sanitizedFolder;
      }
    }

    const objectKey = `${folder}/${randomId}.${verified.format}`;

    // 7. Build public URL from process.env.R2_PUBLIC_BASE_URL
    const publicBase = (
      process.env.R2_PUBLIC_BASE_URL ||
      `https://${r2.accountId}.r2.cloudflarestorage.com/${r2.bucketName}`
    ).replace(/\/$/, "");
    const publicUrl = `${publicBase}/${objectKey}`;

    // 8. Upload to Cloudflare R2 using AWS S3 SDK
    const { PutObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");

    const putCommand = new PutObjectCommand({
      Bucket: r2.bucketName,
      Key: objectKey,
      Body: fileBuffer,
      ContentType: verified.mime,
      Metadata: {
        uploadedAt: new Date().toISOString(),
        contentSha256: crypto.createHash("sha256").update(fileBuffer).digest("hex")
      }
    });

    await r2.client.send(putCommand);
    console.log(`[R2/UPLOAD_SUCCESS] Object ${objectKey} stored in bucket ${r2.bucketName}`);

    // 9. Auto-sync Supabase entity metadata if provided
    const targetTable =
      req.body?.table ||
      req.body?.entity?.table ||
      req.headers["x-target-table"] ||
      (req.query && req.query.table);

    const targetRecordId =
      req.body?.recordId ||
      req.body?.entity?.recordId ||
      req.headers["x-target-record-id"] ||
      (req.query && req.query.recordId);

    const targetColumn =
      req.body?.column ||
      req.body?.entity?.column ||
      req.headers["x-target-column"] ||
      (req.query && req.query.column) ||
      "image_url";

    if (targetTable && targetRecordId) {
      // Validate SQL identifier safety
      if (
        !/^[a-zA-Z0-9_]+$/.test(targetTable) ||
        !/^[a-zA-Z0-9_]+$/.test(targetColumn)
      ) {
        // Roll back R2 object
        try {
          await r2.client.send(new DeleteObjectCommand({
            Bucket: r2.bucketName,
            Key: objectKey
          }));
        } catch (_) {}

        return res.status(400).json({
          ok: false,
          error: "INVALID_ENTITY_IDENTIFIER",
          message: "Target table or column contains invalid characters."
        });
      }

      const supabaseUrl = process.env.SUPABASE_URL;
      const supabaseServiceKey =
        process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

      if (!supabaseUrl || !supabaseServiceKey) {
        // Clean up orphaned object on R2
        try {
          await r2.client.send(new DeleteObjectCommand({
            Bucket: r2.bucketName,
            Key: objectKey
          }));
        } catch (_) {}

        return res.status(500).json({
          ok: false,
          error: "SUPABASE_SYNC_FAILED",
          message: "Supabase service client not configured; rolled back uploaded image from R2 storage."
        });
      }

      const { createClient } = require("@supabase/supabase-js");
      const supabase = createClient(supabaseUrl, supabaseServiceKey);

      const { error: syncError } = await supabase
        .from(targetTable)
        .update({ [targetColumn]: publicUrl })
        .eq("id", targetRecordId);

      if (syncError) {
        console.error(
          `[SUPABASE/SYNC_FAILED] Failed to update ${targetTable}.${targetColumn} for ID ${targetRecordId}:`,
          syncError.message
        );

        // Execute DeleteObjectCommand on R2 to clean up orphaned object
        try {
          await r2.client.send(new DeleteObjectCommand({
            Bucket: r2.bucketName,
            Key: objectKey
          }));
          console.log(
            `[R2/CLEANUP_SUCCESS] Rolled back orphaned object ${objectKey} from bucket ${r2.bucketName}`
          );
        } catch (deleteErr) {
          console.error(
            `[R2/CLEANUP_ERROR] Failed to delete orphaned object ${objectKey}:`,
            deleteErr.message
          );
        }

        return res.status(500).json({
          ok: false,
          error: "SUPABASE_SYNC_FAILED",
          message: `Database sync failed: ${syncError.message}. Cleaned up orphaned object from storage.`
        });
      }

      console.log(
        `[SUPABASE/SYNC_SUCCESS] Updated ${targetTable}.${targetColumn} for record ${targetRecordId}`
      );
    }

    return res.status(200).json({
      ok: true,
      success: true,
      url: publicUrl,
      publicUrl: publicUrl,
      key: objectKey,
      filename: `prod_${randomId}.${verified.format}`,
      verifiedMime: verified.mime,
      sizeBytes: fileBuffer.length,
      synced: Boolean(targetTable && targetRecordId)
    });
  } catch (err) {
    console.error("[UPLOAD/FATAL_ERROR]", err.message);
    return res.status(502).json({
      ok: false,
      error: "UPLOAD_PROCESSING_ERROR",
      message: err.message
    });
  }
};

module.exports.detectMagicBytes = detectMagicBytes;
module.exports.verifyAdminAuth = verifyAdminAuth;
module.exports.getR2Client = getR2Client;
