import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";

import {
  deleteTruckDocument,
  getTruckDocumentFile,
  listTruckDocuments,
  updateTruckDetails,
  uploadTruckDocument,
} from "../../services/truckDocumentService";
import type {
  TruckDocumentType,
  TruckWithDocuments,
} from "../../services/truckDocumentService";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const ALERT_DAYS = 7;

const LOCAL_CATEGORIES = [
  { value: "BAHLA", label: "Bahla" },
  { value: "LIEMBA_SISAL", label: "Liemba Sisal" },
  { value: "NASSOR_RASHID_AHMED", label: "Nassor Rashid Ahmed" },
  { value: "PRIVATE", label: "Private" },
];

function categoryLabel(truck: TruckWithDocuments) {
  if (truck.operation_type !== "LOCAL") return "Transit";
  const found = LOCAL_CATEGORIES.find((c) => c.value === truck.local_category);
  return `Local · ${found ? found.label : "Unassigned"}`;
}

function apiMessage(err: unknown, fallback: string) {
  return (
    (err as { response?: { data?: { message?: string } } })?.response?.data
      ?.message || fallback
  );
}

function dateInput(value?: string | null) {
  return value ? value.slice(0, 10) : "";
}

function shortDate(value?: string | null) {
  if (!value) return "";
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB");
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(file);
  });
}

function dataUrlToBlobUrl(dataUrl: string): string {
  const [meta, base64] = dataUrl.split(",");
  const mime = /data:([^;]+);/.exec(meta)?.[1] || "application/octet-stream";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

function expiryInfo(expiry?: string | null) {
  const value = dateInput(expiry);
  if (!value) {
    return { text: "Not set", color: "var(--muted)", bg: "var(--soft)" };
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round(
    (new Date(`${value}T00:00:00`).getTime() - today.getTime()) / 86_400_000
  );

  if (days < 0) {
    return { text: `Expired ${shortDate(value)}`, color: "var(--danger)", bg: "var(--danger-tint)" };
  }
  if (days === 0) {
    return { text: "Expires today", color: "var(--danger)", bg: "var(--danger-tint)" };
  }
  if (days <= ALERT_DAYS) {
    return { text: `${days} day${days === 1 ? "" : "s"} left`, color: "var(--warning)", bg: "var(--warning-tint)" };
  }
  return { text: shortDate(value), color: "var(--success)", bg: "var(--success-tint)" };
}

function ExpiryBadge({ expiry }: { expiry?: string | null }) {
  const info = expiryInfo(expiry);

  return (
    <span
      style={{
        display: "inline-block",
        padding: "3px 10px",
        borderRadius: 999,
        fontSize: 12.5,
        fontWeight: 600,
        color: info.color,
        background: info.bg,
        whiteSpace: "nowrap",
      }}
    >
      {info.text}
    </span>
  );
}

type Notify = (kind: "error" | "success", message: string) => void;

const FILE_TYPES: TruckDocumentType[] = [
  "TRUCK_INSURANCE",
  "TRUCK_LATRA",
  "TRUCK_REG_CARD",
  "TRUCK_COMESA",
  "TRUCK_USALAMA",
  "TRUCK_PURCHASE",
  "TRUCK_SALE",
];

function Section({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div style={sectionStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        {badge}
      </div>
      {children}
    </div>
  );
}

// ------------------------------------------------------------
// one truck's documents, in a pop-up
// ------------------------------------------------------------

function TruckModal({
  truck,
  notify,
  onRefresh,
  onClose,
  onPreviewImage,
}: {
  truck: TruckWithDocuments;
  notify: Notify;
  onRefresh: () => Promise<void>;
  onClose: () => void;
  onPreviewImage: (src: string, title: string) => void;
}) {
  const [form, setForm] = useState({
    insurance_number: truck.insurance_number || "",
    insurance_expiry_date: dateInput(truck.insurance_expiry_date),
    latra_expiry_date: dateInput(truck.latra_expiry_date),
    comesa_expiry_date: dateInput(truck.comesa_expiry_date),
    usalama_expiry_date: dateInput(truck.usalama_expiry_date),
    purchase_price: truck.purchase_price ? String(Number(truck.purchase_price)) : "",
    purchase_currency: truck.purchase_currency || "USD",
    purchase_date: dateInput(truck.purchase_date),
    sale_price: truck.sale_price ? String(Number(truck.sale_price)) : "",
    sale_currency: truck.sale_currency || "USD",
    sale_date: dateInput(truck.sale_date),
  });
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [localError, setLocalError] = useState("");

  const isSold = truck.status === "SOLD";

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSave() {
    setLocalError("");

    const newSale = Boolean(form.sale_date) && !isSold;

    if (
      newSale &&
      !window.confirm(
        `Recording a sale marks ${truck.plate_number} as Sold and removes it from its driver and trailer. All its records and documents stay saved. Continue?`
      )
    ) {
      return;
    }

    try {
      setSaving(true);
      const result = await updateTruckDetails(truck.id, form);
      notify(
        "success",
        result.marked_sold
          ? `${truck.plate_number} saved and marked as Sold.`
          : `${truck.plate_number}: details saved.`
      );
      await onRefresh();
    } catch (err) {
      setLocalError(apiMessage(err, "Failed to save the details."));
    } finally {
      setSaving(false);
    }
  }

  async function handleUpload(type: TruckDocumentType, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      setLocalError("Upload a JPG, PNG or WEBP image, or a PDF file.");
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setLocalError("File must be 5 MB or smaller.");
      return;
    }

    try {
      setLocalError("");
      setBusy(type);
      const dataUrl = await readFile(file);
      await uploadTruckDocument(truck.id, type, {
        file_data: dataUrl,
        file_name: file.name,
      });
      notify("success", `${truck.plate_number}: file uploaded.`);
      await onRefresh();
    } catch (err) {
      setLocalError(apiMessage(err, "Failed to upload the file."));
    } finally {
      setBusy(null);
    }
  }

  async function handleView(documentId: string, title: string) {
    try {
      setBusy(documentId);
      const file = await getTruckDocumentFile(documentId);

      if (file.file_url.startsWith("data:application/pdf")) {
        window.open(dataUrlToBlobUrl(file.file_url), "_blank", "noopener");
      } else {
        onPreviewImage(file.file_url, `${truck.plate_number} — ${title}`);
      }
    } catch (err) {
      setLocalError(apiMessage(err, "Could not open the file."));
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(documentId: string, title: string) {
    if (!window.confirm(`Delete the ${title} file for ${truck.plate_number}?`)) return;

    try {
      setBusy(documentId);
      await deleteTruckDocument(documentId);
      notify("success", `${title} file deleted.`);
      await onRefresh();
    } catch (err) {
      setLocalError(apiMessage(err, "Failed to delete the file."));
    } finally {
      setBusy(null);
    }
  }

  function fileBox(
    type: TruckDocumentType,
    title: string,
    uploadLabel: string
  ) {
    const doc = truck.documents.find((d) => d.document_type === type);
    const working = busy === type || (doc && busy === doc.id);

    return (
      <div style={{ marginTop: 12 }}>
        {doc ? (
          <div style={{ fontSize: 13, marginBottom: 8 }}>
            <strong>On file:</strong> {doc.file_name || "Uploaded file"}
            <div style={{ opacity: 0.7 }}>
              Uploaded {new Date(doc.created_at).toLocaleDateString("en-GB")}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
              <button
                type="button"
                className="button button-secondary"
                disabled={Boolean(working)}
                onClick={() => void handleView(doc.id, title)}
              >
                View
              </button>
              <button
                type="button"
                className="button button-danger"
                disabled={Boolean(working)}
                onClick={() => void handleDelete(doc.id, title)}
              >
                Delete
              </button>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 13, opacity: 0.7, marginBottom: 8 }}>
            No file uploaded yet.
          </div>
        )}

        <label style={{ fontSize: 13 }}>
          {doc ? "Replace" : uploadLabel} (JPG, PNG, WEBP or PDF, max 5 MB)
        </label>
        <input
          className="input"
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          disabled={Boolean(working)}
          onChange={(e) => void handleUpload(type, e)}
        />
        {working && <div style={{ fontSize: 12 }}>Working...</div>}
      </div>
    );
  }

  return (
    <div role="presentation" onClick={() => !saving && onClose()} style={overlayStyle}>
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={modalStyle}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <h2 style={{ margin: 0 }}>{truck.plate_number}</h2>
            <div style={{ opacity: 0.75, marginTop: 4 }}>
              {[truck.truck_type, categoryLabel(truck), isSold ? "Sold" : ""]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
          <button type="button" className="button button-secondary" onClick={onClose}>
            Close
          </button>
        </div>

        {localError && (
          <p role="alert" className="error" style={{ marginTop: 16 }}>
            {localError}
          </p>
        )}

        <div style={gridStyle}>
          <Section title="Insurance" badge={<ExpiryBadge expiry={form.insurance_expiry_date} />}>
            <div className="form-group" style={{ marginTop: 12 }}>
              <label>Insurance Number</label>
              <input
                className="input"
                value={form.insurance_number}
                onChange={(e) => set("insurance_number", e.target.value)}
              />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Expiry Date</label>
              <input
                className="input"
                type="date"
                value={form.insurance_expiry_date}
                onChange={(e) => set("insurance_expiry_date", e.target.value)}
              />
            </div>
            {fileBox("TRUCK_INSURANCE", "Insurance", "Import insurance copy")}
          </Section>

          <Section title="LATRA" badge={<ExpiryBadge expiry={form.latra_expiry_date} />}>
            <div className="form-group" style={{ marginTop: 12, marginBottom: 0 }}>
              <label>Expiry Date</label>
              <input
                className="input"
                type="date"
                value={form.latra_expiry_date}
                onChange={(e) => set("latra_expiry_date", e.target.value)}
              />
            </div>
            {fileBox("TRUCK_LATRA", "LATRA", "Import LATRA copy")}
          </Section>

          <Section title="Registration Card">
            {fileBox("TRUCK_REG_CARD", "Registration Card", "Import registration card")}
          </Section>

          <Section title="COMESA" badge={<ExpiryBadge expiry={form.comesa_expiry_date} />}>
            <div className="form-group" style={{ marginTop: 12, marginBottom: 0 }}>
              <label>Expiry Date</label>
              <input
                className="input"
                type="date"
                value={form.comesa_expiry_date}
                onChange={(e) => set("comesa_expiry_date", e.target.value)}
              />
            </div>
            {fileBox("TRUCK_COMESA", "COMESA", "Import COMESA copy")}
          </Section>

          <Section title="USALAMA Sticker" badge={<ExpiryBadge expiry={form.usalama_expiry_date} />}>
            <div className="form-group" style={{ marginTop: 12, marginBottom: 0 }}>
              <label>Expiry Date</label>
              <input
                className="input"
                type="date"
                value={form.usalama_expiry_date}
                onChange={(e) => set("usalama_expiry_date", e.target.value)}
              />
            </div>
            {fileBox("TRUCK_USALAMA", "USALAMA Sticker", "Import USALAMA copy")}
          </Section>

          <Section title="Purchase">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: 8, marginTop: 12 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Price Bought</label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="any"
                  value={form.purchase_price}
                  onChange={(e) => set("purchase_price", e.target.value)}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Currency</label>
                <select
                  className="input"
                  value={form.purchase_currency}
                  onChange={(e) => set("purchase_currency", e.target.value)}
                >
                  <option value="USD">USD</option>
                  <option value="TZS">TZS</option>
                </select>
              </div>
            </div>
            <div className="form-group" style={{ marginTop: 12, marginBottom: 0 }}>
              <label>Date Bought</label>
              <input
                className="input"
                type="date"
                value={form.purchase_date}
                onChange={(e) => set("purchase_date", e.target.value)}
              />
            </div>
            {fileBox("TRUCK_PURCHASE", "Purchase invoice", "Import purchase invoice")}
          </Section>

          <Section
            title="Sale"
            badge={
              isSold ? (
                <span className="status-badge status-danger">Sold</span>
              ) : undefined
            }
          >
            <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: 8, marginTop: 12 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Price Sold For</label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="any"
                  value={form.sale_price}
                  onChange={(e) => set("sale_price", e.target.value)}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Currency</label>
                <select
                  className="input"
                  value={form.sale_currency}
                  onChange={(e) => set("sale_currency", e.target.value)}
                >
                  <option value="USD">USD</option>
                  <option value="TZS">TZS</option>
                </select>
              </div>
            </div>
            <div className="form-group" style={{ marginTop: 12, marginBottom: 0 }}>
              <label>Date Sold</label>
              <input
                className="input"
                type="date"
                value={form.sale_date}
                onChange={(e) => set("sale_date", e.target.value)}
              />
              {!isSold && (
                <small>
                  Saving a sale date marks the truck as Sold. Its records and
                  documents stay saved.
                </small>
              )}
            </div>
            {fileBox("TRUCK_SALE", "Sale document", "Import sale document")}
          </Section>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 24 }}>
          <button
            type="button"
            className="button"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? "Saving..." : "Save Details"}
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={saving}
            onClick={onClose}
          >
            Close
          </button>
        </div>
        <small style={{ display: "block", marginTop: 8 }}>
          Files upload as soon as you choose them. Numbers, prices and dates are
          saved with Save Details.
        </small>
      </div>
    </div>
  );
}

// ------------------------------------------------------------
// page
// ------------------------------------------------------------

export default function TruckDocumentsPage() {
  const [trucks, setTrucks] = useState<TruckWithDocuments[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"ALL" | "TRANSIT" | "LOCAL">("ALL");
  const [localFilter, setLocalFilter] = useState("ALL");
  const [showSold, setShowSold] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ src: string; title: string } | null>(null);

  async function load(showLoader = true) {
    try {
      if (showLoader) setLoading(true);
      setTrucks(await listTruckDocuments());
    } catch (err) {
      setError(apiMessage(err, "Failed to load truck documents."));
    } finally {
      if (showLoader) setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function notify(kind: "error" | "success", message: string) {
    setError(kind === "error" ? message : "");
    setSuccess(kind === "success" ? message : "");
  }

  const counts = useMemo(() => {
    const active = trucks.filter((t) => t.status !== "SOLD");
    return {
      all: active.length,
      transit: active.filter((t) => t.operation_type !== "LOCAL").length,
      local: active.filter((t) => t.operation_type === "LOCAL").length,
      sold: trucks.length - active.length,
    };
  }, [trucks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();

    return trucks.filter((t) => {
      if (t.status === "SOLD" && !showSold) return false;
      if (view === "TRANSIT" && t.operation_type === "LOCAL") return false;
      if (view === "LOCAL") {
        if (t.operation_type !== "LOCAL") return false;
        if (localFilter !== "ALL" && t.local_category !== localFilter) return false;
      }
      if (!q) return true;
      return [t.plate_number, t.truck_type, t.insurance_number]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [trucks, search, view, localFilter, showSold]);

  const openTruck = trucks.find((t) => t.id === openId) || null;

  return (
    <div className="page">
      <p style={{ marginBottom: 8 }}>
        <Link to="/company-admin/documents">← Back to Documents</Link>
      </p>
      <h1>Truck Documents</h1>
      <p>
        Insurance, LATRA, registration card, COMESA, USALAMA sticker, and the
        purchase and sale records of every truck. You are notified every day
        during the last {ALERT_DAYS} days before insurance, LATRA, COMESA or
        USALAMA expires.
      </p>

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="success" role="status">
          {success}
        </div>
      )}

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={view === "ALL"}
          className={`tab${view === "ALL" ? " tab-active" : ""}`}
          onClick={() => {
            setView("ALL");
            setLocalFilter("ALL");
          }}
        >
          All <span className="tab-count">{counts.all}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "TRANSIT"}
          className={`tab${view === "TRANSIT" ? " tab-active" : ""}`}
          onClick={() => {
            setView("TRANSIT");
            setLocalFilter("ALL");
          }}
        >
          Transit <span className="tab-count">{counts.transit}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "LOCAL"}
          className={`tab${view === "LOCAL" ? " tab-active" : ""}`}
          onClick={() => setView("LOCAL")}
        >
          Local <span className="tab-count">{counts.local}</span>
        </button>
      </div>

      {view === "LOCAL" && (
        <div className="chips">
          <button
            type="button"
            className={`chip${localFilter === "ALL" ? " chip-active" : ""}`}
            onClick={() => setLocalFilter("ALL")}
          >
            All local
          </button>
          {LOCAL_CATEGORIES.map((c) => (
            <button
              key={c.value}
              type="button"
              className={`chip${localFilter === c.value ? " chip-active" : ""}`}
              onClick={() => setLocalFilter(c.value)}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      <div className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <input
            className="input"
            style={{ maxWidth: 320 }}
            placeholder="Search trucks"
            aria-label="Search trucks"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {counts.sold > 0 && (
            <label
              style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, fontWeight: 400 }}
            >
              <input
                type="checkbox"
                checked={showSold}
                onChange={(e) => setShowSold(e.target.checked)}
              />
              Include sold trucks ({counts.sold})
            </label>
          )}
        </div>

        {loading ? (
          <p>Loading trucks...</p>
        ) : filtered.length === 0 ? (
          <p>
            {trucks.length === 0
              ? "No trucks registered yet."
              : "No trucks match your filters."}
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
              <thead>
                <tr>
                  <th style={thStyle}>Truck</th>
                  <th style={thStyle}>Insurance</th>
                  <th style={thStyle}>LATRA</th>
                  <th style={thStyle}>COMESA</th>
                  <th style={thStyle}>USALAMA</th>
                  <th style={thStyle}>Files</th>
                  <th style={thStyle}></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => {
                  const files = t.documents.filter((d) =>
                    FILE_TYPES.includes(d.document_type)
                  ).length;

                  return (
                    <tr key={t.id}>
                      <td style={tdStyle}>
                        <strong>{t.plate_number}</strong>
                        <div style={subStyle}>
                          {categoryLabel(t)}
                          {t.status === "SOLD" ? " · Sold" : ""}
                        </div>
                      </td>
                      <td style={tdStyle}>
                        <ExpiryBadge expiry={t.insurance_expiry_date} />
                      </td>
                      <td style={tdStyle}>
                        <ExpiryBadge expiry={t.latra_expiry_date} />
                      </td>
                      <td style={tdStyle}>
                        <ExpiryBadge expiry={t.comesa_expiry_date} />
                      </td>
                      <td style={tdStyle}>
                        <ExpiryBadge expiry={t.usalama_expiry_date} />
                      </td>
                      <td style={tdStyle}>
                        {files} of {FILE_TYPES.length}
                      </td>
                      <td style={tdStyle}>
                        <button
                          type="button"
                          className="button"
                          onClick={() => setOpenId(t.id)}
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {openTruck && (
        <TruckModal
          key={openTruck.id}
          truck={openTruck}
          notify={notify}
          onRefresh={() => load(false)}
          onClose={() => setOpenId(null)}
          onPreviewImage={(src, title) => setPreview({ src, title })}
        />
      )}

      {preview && (
        <div role="presentation" onClick={() => setPreview(null)} style={previewOverlayStyle}>
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            style={previewModalStyle}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 16, marginBottom: 12 }}>
              <strong>{preview.title}</strong>
              <button type="button" className="button button-secondary" onClick={() => setPreview(null)}>
                Close
              </button>
            </div>
            <img
              src={preview.src}
              alt={preview.title}
              style={{
                display: "block",
                maxWidth: "90vw",
                maxHeight: "78vh",
                objectFit: "contain",
                margin: "0 auto",
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const thStyle: CSSProperties = {
  textAlign: "left",
  padding: 10,
  borderBottom: "1px solid var(--line)",
  whiteSpace: "nowrap",
};

const tdStyle: CSSProperties = {
  padding: 10,
  borderBottom: "1px solid var(--line)",
  verticalAlign: "middle",
};

const subStyle: CSSProperties = { fontSize: 12, marginTop: 4, opacity: 0.75 };

const sectionStyle: CSSProperties = {
  border: "1px solid var(--line)",
  borderRadius: 8,
  padding: 16,
};

const gridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
  gap: 16,
  marginTop: 20,
};

const overlayStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 9000,
  background: "rgba(0,0,0,0.6)",
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "center",
  padding: 20,
  overflowY: "auto",
};

const modalStyle: CSSProperties = {
  background: "#fff",
  color: "var(--ink)",
  width: "min(1100px, 96vw)",
  padding: 24,
  borderRadius: 12,
  boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
  margin: "20px 0",
};

const previewOverlayStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 9999,
  background: "rgba(0,0,0,0.82)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 20,
};

const previewModalStyle: CSSProperties = {
  background: "#fff",
  color: "var(--ink)",
  maxWidth: "95vw",
  maxHeight: "95vh",
  overflow: "auto",
  padding: 16,
  borderRadius: 12,
};
