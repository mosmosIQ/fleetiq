import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, CSSProperties, FormEvent, ReactNode } from "react";

import {
  createContract,
  createProperty,
  createRenter,
  getContractFile,
  getProperty,
  listProperties,
  updateContract,
  updateProperty,
  updateRenter,
} from "../../services/rentalService";
import type {
  PropertyDetail,
  RentalProperty,
} from "../../services/rentalService";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const SOON_DAYS = 30;

// ------------------------------------------------------------
// helpers
// ------------------------------------------------------------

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
  if (!value) return "-";
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB");
}

function addMonths(start: string, months: number) {
  if (!start || !Number.isFinite(months) || months <= 0) return "";

  const [y, m, d] = start.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
  ).getUTCDate();

  const result = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, lastDay))
  );

  return result.toISOString().slice(0, 10);
}

function durationText(months?: number | null) {
  if (!months) return "-";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts: string[] = [];
  if (years) parts.push(`${years} year${years === 1 ? "" : "s"}`);
  if (rest) parts.push(`${rest} month${rest === 1 ? "" : "s"}`);
  return parts.join(" ");
}

type ContractState = "none" | "expired" | "soon" | "valid";

function contractState(expiry?: string | null): {
  state: ContractState;
  days: number;
} {
  const value = dateInput(expiry);
  if (!value) return { state: "none", days: 0 };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round(
    (new Date(`${value}T00:00:00`).getTime() - today.getTime()) / 86_400_000
  );

  if (days < 0) return { state: "expired", days };
  if (days <= SOON_DAYS) return { state: "soon", days };
  return { state: "valid", days };
}

function ExpiryBadge({ expiry }: { expiry?: string | null }) {
  const { state, days } = contractState(expiry);

  const look: Record<ContractState, { text: string; color: string; bg: string }> = {
    none: { text: "No contract", color: "var(--muted)", bg: "var(--soft)" },
    expired: {
      text: `Expired ${shortDate(expiry)}`,
      color: "var(--danger)",
      bg: "var(--danger-tint)",
    },
    soon: {
      text: days === 0 ? "Expires today" : `${days} day${days === 1 ? "" : "s"} left`,
      color: "var(--warning)",
      bg: "var(--warning-tint)",
    },
    valid: {
      text: `Until ${shortDate(expiry)}`,
      color: "var(--success)",
      bg: "var(--success-tint)",
    },
  };

  const item = look[state];

  return (
    <span
      style={{
        display: "inline-block",
        padding: "3px 10px",
        borderRadius: 999,
        fontSize: 12.5,
        fontWeight: 600,
        color: item.color,
        background: item.bg,
        whiteSpace: "nowrap",
      }}
    >
      {item.text}
    </span>
  );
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

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="form-group">
      <label>{label}</label>
      {children}
    </div>
  );
}

function Modal({ children, onClose, wide }: { children: ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div role="presentation" onClick={onClose} style={overlayStyle}>
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{ ...modalStyle, width: wide ? "min(1000px, 96vw)" : "min(560px, 96vw)" }}
      >
        {children}
      </div>
    </div>
  );
}

type Notify = (kind: "error" | "success", message: string) => void;

// ------------------------------------------------------------
// one property: details, tenants and contracts
// ------------------------------------------------------------

const emptyRenter = {
  full_name: "",
  phone: "",
  email: "",
  id_number: "",
  move_in_date: "",
  move_out_date: "",
  notes: "",
};

const emptyContract = {
  rental_tenant_id: "",
  start_date: "",
  duration_months: "",
  expiry_date: "",
  file_data: "",
  file_name: "",
};

function PropertyModal({
  propertyId,
  notify,
  onChanged,
  onClose,
  onPreview,
}: {
  propertyId: string;
  notify: Notify;
  onChanged: () => Promise<void>;
  onClose: () => void;
  onPreview: (src: string, title: string) => void;
}) {
  const [detail, setDetail] = useState<PropertyDetail | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [info, setInfo] = useState({ name: "", location: "", plot_number: "", notes: "" });

  const [renterForm, setRenterForm] = useState(emptyRenter);
  const [renterOpen, setRenterOpen] = useState(false);
  const [editingRenter, setEditingRenter] = useState<string | null>(null);

  const [contractForm, setContractForm] = useState(emptyContract);
  const [contractOpen, setContractOpen] = useState(false);
  const [editingContract, setEditingContract] = useState<string | null>(null);

  async function load() {
    try {
      const data = await getProperty(propertyId);
      setDetail(data);
      setInfo({
        name: data.property.name,
        location: data.property.location,
        plot_number: data.property.plot_number || "",
        notes: data.property.notes || "",
      });
    } catch (err) {
      setError(apiMessage(err, "Failed to load the property."));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);

  async function refresh() {
    await load();
    await onChanged();
  }

  // ---- property details
  async function saveInfo(event: FormEvent) {
    event.preventDefault();
    setError("");

    if (!info.name.trim() || !info.location.trim()) {
      setError("The house name and location are required.");
      return;
    }

    try {
      setSaving(true);
      await updateProperty(propertyId, info);
      notify("success", "Property details saved.");
      await refresh();
    } catch (err) {
      setError(apiMessage(err, "Failed to save the property."));
    } finally {
      setSaving(false);
    }
  }

  // ---- tenants
  function openRenter(id: string | null) {
    setError("");
    setEditingRenter(id);

    const found = detail?.tenants.find((t) => t.id === id);
    setRenterForm(
      found
        ? {
            full_name: found.full_name,
            phone: found.phone || "",
            email: found.email || "",
            id_number: found.id_number || "",
            move_in_date: dateInput(found.move_in_date),
            move_out_date: dateInput(found.move_out_date),
            notes: found.notes || "",
          }
        : emptyRenter
    );
    setRenterOpen(true);
  }

  async function saveRenter(event: FormEvent) {
    event.preventDefault();
    setError("");

    if (!renterForm.full_name.trim()) {
      setError("Enter the tenant's name.");
      return;
    }

    try {
      setSaving(true);

      if (editingRenter) {
        await updateRenter(editingRenter, renterForm);
      } else {
        await createRenter(propertyId, renterForm);
      }

      notify("success", "Tenant saved.");
      setRenterOpen(false);
      setEditingRenter(null);
      await refresh();
    } catch (err) {
      setError(apiMessage(err, "Failed to save the tenant."));
    } finally {
      setSaving(false);
    }
  }

  // ---- contracts
  function openContract(id: string | null) {
    setError("");
    setEditingContract(id);

    const found = detail?.contracts.find((c) => c.id === id);
    setContractForm(
      found
        ? {
            rental_tenant_id: found.rental_tenant_id || "",
            start_date: dateInput(found.start_date),
            duration_months: found.duration_months ? String(found.duration_months) : "",
            expiry_date: dateInput(found.expiry_date),
            file_data: "",
            file_name: "",
          }
        : {
            ...emptyContract,
            rental_tenant_id:
              detail?.tenants.find((t) => !t.move_out_date)?.id || "",
          }
    );
    setContractOpen(true);
  }

  function changeContract(patch: Partial<typeof emptyContract>) {
    setContractForm((current) => {
      const next = { ...current, ...patch };

      // expiry follows start date + duration until you type your own
      if ("start_date" in patch || "duration_months" in patch) {
        const calculated = addMonths(next.start_date, Number(next.duration_months));
        if (calculated) next.expiry_date = calculated;
      }

      return next;
    });
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Upload a JPG, PNG or WEBP picture, or a PDF file.");
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setError("The file must be 5 MB or smaller.");
      return;
    }

    try {
      setError("");
      const dataUrl = await readFile(file);
      setContractForm((current) => ({
        ...current,
        file_data: dataUrl,
        file_name: file.name,
      }));
    } catch (err) {
      setError(apiMessage(err, "Could not read the file."));
    }
  }

  async function saveContract(event: FormEvent) {
    event.preventDefault();
    setError("");

    if (!contractForm.expiry_date) {
      setError("Enter the expiry date, or the start date and duration.");
      return;
    }

    const payload = {
      rental_tenant_id: contractForm.rental_tenant_id,
      start_date: contractForm.start_date,
      duration_months: contractForm.duration_months,
      expiry_date: contractForm.expiry_date,
      ...(contractForm.file_data
        ? { file_data: contractForm.file_data, file_name: contractForm.file_name }
        : {}),
    };

    try {
      setSaving(true);

      if (editingContract) {
        await updateContract(editingContract, payload);
      } else {
        await createContract(propertyId, payload);
      }

      notify("success", "Contract saved.");
      setContractOpen(false);
      setEditingContract(null);
      await refresh();
    } catch (err) {
      setError(apiMessage(err, "Failed to save the contract."));
    } finally {
      setSaving(false);
    }
  }

  async function viewContract(contractId: string) {
    try {
      const file = await getContractFile(contractId);

      if (file.file_url.startsWith("data:application/pdf")) {
        window.open(dataUrlToBlobUrl(file.file_url), "_blank", "noopener");
      } else {
        onPreview(file.file_url, `${info.name} — contract`);
      }
    } catch (err) {
      setError(apiMessage(err, "Could not open the contract."));
    }
  }

  if (!detail) {
    return (
      <Modal onClose={onClose} wide>
        {error ? <p className="error">{error}</p> : <p>Loading property...</p>}
        <button type="button" className="button button-secondary" onClick={onClose}>
          Close
        </button>
      </Modal>
    );
  }

  return (
    <Modal onClose={() => !saving && onClose()} wide>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0 }}>{detail.property.name}</h2>
          <div style={{ color: "var(--muted)", marginTop: 4 }}>
            {detail.property.location}
            {detail.property.plot_number ? ` · Plot ${detail.property.plot_number}` : ""}
          </div>
        </div>
        <button type="button" className="button button-secondary" onClick={onClose}>
          Close
        </button>
      </div>

      {error && (
        <p role="alert" className="error" style={{ marginTop: 16 }}>
          {error}
        </p>
      )}

      {/* ---------- details ---------- */}
      <form onSubmit={saveInfo} style={sectionStyle}>
        <h3>Property details</h3>
        <div className="grid">
          <Field label="House / property name *">
            <input
              className="input"
              value={info.name}
              onChange={(e) => setInfo({ ...info, name: e.target.value })}
            />
          </Field>
          <Field label="Location *">
            <input
              className="input"
              value={info.location}
              onChange={(e) => setInfo({ ...info, location: e.target.value })}
            />
          </Field>
          <Field label="Plot number">
            <input
              className="input"
              value={info.plot_number}
              onChange={(e) => setInfo({ ...info, plot_number: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Notes">
          <textarea
            className="input"
            rows={2}
            value={info.notes}
            onChange={(e) => setInfo({ ...info, notes: e.target.value })}
          />
        </Field>
        <button type="submit" className="button" disabled={saving}>
          {saving ? "Saving..." : "Save Details"}
        </button>
      </form>

      {/* ---------- tenants ---------- */}
      <div style={sectionStyle}>
        <div style={sectionHeader}>
          <h3 style={{ margin: 0 }}>Tenants</h3>
          {!renterOpen && (
            <button type="button" className="button" onClick={() => openRenter(null)}>
              Add Tenant
            </button>
          )}
        </div>

        {renterOpen && (
          <form onSubmit={saveRenter} style={subFormStyle}>
            <h3>{editingRenter ? "Edit tenant" : "New tenant"}</h3>
            <div className="grid">
              <Field label="Full name *">
                <input
                  className="input"
                  value={renterForm.full_name}
                  onChange={(e) => setRenterForm({ ...renterForm, full_name: e.target.value })}
                />
              </Field>
              <Field label="Phone number">
                <input
                  className="input"
                  value={renterForm.phone}
                  onChange={(e) => setRenterForm({ ...renterForm, phone: e.target.value })}
                />
              </Field>
              <Field label="Email">
                <input
                  className="input"
                  type="email"
                  value={renterForm.email}
                  onChange={(e) => setRenterForm({ ...renterForm, email: e.target.value })}
                />
              </Field>
              <Field label="ID / passport number">
                <input
                  className="input"
                  value={renterForm.id_number}
                  onChange={(e) => setRenterForm({ ...renterForm, id_number: e.target.value })}
                />
              </Field>
              <Field label="Moved in">
                <input
                  className="input"
                  type="date"
                  value={renterForm.move_in_date}
                  onChange={(e) => setRenterForm({ ...renterForm, move_in_date: e.target.value })}
                />
              </Field>
              <Field label="Moved out (when they leave)">
                <input
                  className="input"
                  type="date"
                  value={renterForm.move_out_date}
                  min={renterForm.move_in_date || undefined}
                  onChange={(e) => setRenterForm({ ...renterForm, move_out_date: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Notes">
              <textarea
                className="input"
                rows={2}
                value={renterForm.notes}
                onChange={(e) => setRenterForm({ ...renterForm, notes: e.target.value })}
              />
            </Field>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="button" disabled={saving}>
                {saving ? "Saving..." : "Save Tenant"}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setRenterOpen(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {detail.tenants.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>No tenants added yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
              <thead>
                <tr>
                  <th style={thStyle}>Name</th>
                  <th style={thStyle}>Contact</th>
                  <th style={thStyle}>ID number</th>
                  <th style={thStyle}>Stay</th>
                  <th style={thStyle}></th>
                </tr>
              </thead>
              <tbody>
                {detail.tenants.map((t) => (
                  <tr key={t.id}>
                    <td style={tdStyle}>
                      <strong>{t.full_name}</strong>
                      <div style={subStyle}>
                        {t.move_out_date ? "Moved out" : "Living there now"}
                      </div>
                    </td>
                    <td style={tdStyle}>
                      {t.phone || "-"}
                      {t.email && <div style={subStyle}>{t.email}</div>}
                    </td>
                    <td style={tdStyle}>{t.id_number || "-"}</td>
                    <td style={tdStyle}>
                      {t.move_in_date ? shortDate(t.move_in_date) : "-"}
                      {t.move_out_date ? ` → ${shortDate(t.move_out_date)}` : ""}
                    </td>
                    <td style={tdStyle}>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => openRenter(t.id)}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ---------- contracts ---------- */}
      <div style={sectionStyle}>
        <div style={sectionHeader}>
          <h3 style={{ margin: 0 }}>Contracts</h3>
          {!contractOpen && (
            <button type="button" className="button" onClick={() => openContract(null)}>
              Add Contract
            </button>
          )}
        </div>

        {contractOpen && (
          <form onSubmit={saveContract} style={subFormStyle}>
            <h3>{editingContract ? "Edit contract" : "New contract"}</h3>
            <div className="grid">
              <Field label="Tenant">
                <select
                  className="input"
                  value={contractForm.rental_tenant_id}
                  onChange={(e) => changeContract({ rental_tenant_id: e.target.value })}
                >
                  <option value="">No tenant selected</option>
                  {detail.tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name}
                      {t.move_out_date ? " (moved out)" : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Start date">
                <input
                  className="input"
                  type="date"
                  value={contractForm.start_date}
                  onChange={(e) => changeContract({ start_date: e.target.value })}
                />
              </Field>
              <Field label="Duration (months)">
                <input
                  className="input"
                  type="number"
                  min="1"
                  step="1"
                  value={contractForm.duration_months}
                  onChange={(e) => changeContract({ duration_months: e.target.value })}
                />
                {Number(contractForm.duration_months) > 0 && (
                  <small>= {durationText(Number(contractForm.duration_months))}</small>
                )}
              </Field>
              <Field label="Expiry date *">
                <input
                  className="input"
                  type="date"
                  value={contractForm.expiry_date}
                  min={contractForm.start_date || undefined}
                  onChange={(e) => changeContract({ expiry_date: e.target.value })}
                />
                <small>Filled in from the start date and duration, and you can change it.</small>
              </Field>
            </div>

            <Field label="Picture or scan of the contract">
              <input
                className="input"
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={(e) => void chooseFile(e)}
              />
              {contractForm.file_name ? (
                <small>Selected: {contractForm.file_name}</small>
              ) : editingContract ? (
                <small>Leave empty to keep the file already saved.</small>
              ) : (
                <small>JPG, PNG, WEBP or PDF, up to 5 MB.</small>
              )}
            </Field>

            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="button" disabled={saving}>
                {saving ? "Saving..." : "Save Contract"}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setContractOpen(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {detail.contracts.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>No contracts added yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 680 }}>
              <thead>
                <tr>
                  <th style={thStyle}>Tenant</th>
                  <th style={thStyle}>Start</th>
                  <th style={thStyle}>Duration</th>
                  <th style={thStyle}>Expiry</th>
                  <th style={thStyle}>Contract file</th>
                  <th style={thStyle}></th>
                </tr>
              </thead>
              <tbody>
                {detail.contracts.map((c) => (
                  <tr key={c.id}>
                    <td style={tdStyle}>{c.renter_name || "-"}</td>
                    <td style={tdStyle}>{shortDate(c.start_date)}</td>
                    <td style={tdStyle}>{durationText(c.duration_months)}</td>
                    <td style={tdStyle}>
                      <ExpiryBadge expiry={c.expiry_date} />
                    </td>
                    <td style={tdStyle}>
                      {c.has_file ? (
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => void viewContract(c.id)}
                        >
                          View
                        </button>
                      ) : (
                        <span style={{ color: "var(--muted)" }}>None</span>
                      )}
                    </td>
                    <td style={tdStyle}>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => openContract(c.id)}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------
// the page
// ------------------------------------------------------------

type Filter = "ALL" | "SOON" | "EXPIRED" | "NO_CONTRACT" | "VACANT";

export default function RentalsPage() {
  const [properties, setProperties] = useState<RentalProperty[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");

  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({ name: "", location: "", plot_number: "", notes: "" });
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState("");

  const [openId, setOpenId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ src: string; title: string } | null>(null);

  async function load(showLoader = true) {
    try {
      if (showLoader) setLoading(true);
      setProperties(await listProperties());
    } catch (err) {
      setError(apiMessage(err, "Failed to load the properties."));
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

  const summary = useMemo(() => {
    let occupied = 0;
    let soon = 0;
    let expired = 0;

    for (const p of properties) {
      if (p.current_renter_id) occupied += 1;
      const { state } = contractState(p.contract_expiry_date);
      if (state === "soon") soon += 1;
      if (state === "expired") expired += 1;
    }

    return { total: properties.length, occupied, soon, expired };
  }, [properties]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();

    return properties.filter((p) => {
      const { state } = contractState(p.contract_expiry_date);

      if (filter === "SOON" && state !== "soon") return false;
      if (filter === "EXPIRED" && state !== "expired") return false;
      if (filter === "NO_CONTRACT" && state !== "none") return false;
      if (filter === "VACANT" && p.current_renter_id) return false;

      if (!q) return true;

      return [p.name, p.location, p.plot_number, p.current_renter_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [properties, search, filter]);

  async function handleAdd(event: FormEvent) {
    event.preventDefault();
    setAddError("");

    if (!addForm.name.trim() || !addForm.location.trim()) {
      setAddError("Enter the house name and the location.");
      return;
    }

    try {
      setAdding(true);
      await createProperty(addForm);
      setAddForm({ name: "", location: "", plot_number: "", notes: "" });
      setAddOpen(false);
      notify("success", "Property added.");
      await load(false);
    } catch (err) {
      setAddError(apiMessage(err, "Failed to add the property."));
    } finally {
      setAdding(false);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Properties</h1>
          <p className="rental-intro">
            Your houses, their tenants and rental contracts, with expiry dates.
          </p>
        </div>
        <button type="button" className="button" onClick={() => setAddOpen(true)}>
          Add Property
        </button>
      </div>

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

      <div className="grid grid-4" style={{ marginBottom: 20 }}>
        <div className="stat-card">
          <p className="stat-card-title">Properties</p>
          <h2 className="stat-card-value">{summary.total}</h2>
        </div>
        <div className="stat-card">
          <p className="stat-card-title">Occupied</p>
          <h2 className="stat-card-value">{summary.occupied}</h2>
          <p className="stat-card-subtitle">{summary.total - summary.occupied} vacant</p>
        </div>
        <div className="stat-card">
          <p className="stat-card-title">Expiring in {SOON_DAYS} days</p>
          <h2 className="stat-card-value">{summary.soon}</h2>
        </div>
        <div className="stat-card">
          <p className="stat-card-title">Contracts expired</p>
          <h2 className="stat-card-value">{summary.expired}</h2>
        </div>
      </div>

      <div className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            marginBottom: 12,
          }}
        >
          <input
            className="input"
            style={{ maxWidth: 320 }}
            placeholder="Search properties"
            aria-label="Search properties"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="input"
            style={{ maxWidth: 240 }}
            value={filter}
            aria-label="Filter properties"
            onChange={(e) => setFilter(e.target.value as Filter)}
          >
            <option value="ALL">All properties</option>
            <option value="SOON">Contract expiring soon</option>
            <option value="EXPIRED">Contract expired</option>
            <option value="NO_CONTRACT">No contract</option>
            <option value="VACANT">Vacant</option>
          </select>
        </div>

        {loading ? (
          <p>Loading properties...</p>
        ) : visible.length === 0 ? (
          <p>
            {properties.length === 0
              ? "No properties yet. Use Add Property to start."
              : "No properties match your search."}
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860 }}>
              <thead>
                <tr>
                  <th style={thStyle}>Property</th>
                  <th style={thStyle}>Location</th>
                  <th style={thStyle}>Plot no.</th>
                  <th style={thStyle}>Tenant</th>
                  <th style={thStyle}>Contract</th>
                  <th style={thStyle}></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => (
                  <tr key={p.id}>
                    <td style={tdStyle}>
                      <strong>{p.name}</strong>
                    </td>
                    <td style={tdStyle}>{p.location}</td>
                    <td style={tdStyle}>{p.plot_number || "-"}</td>
                    <td style={tdStyle}>
                      {p.current_renter_name ? (
                        <>
                          {p.current_renter_name}
                          {p.current_renter_phone && (
                            <div style={subStyle}>{p.current_renter_phone}</div>
                          )}
                        </>
                      ) : (
                        <span style={{ color: "var(--muted)" }}>Vacant</span>
                      )}
                    </td>
                    <td style={tdStyle}>
                      <ExpiryBadge expiry={p.contract_expiry_date} />
                      {p.contract_duration_months ? (
                        <div style={subStyle}>
                          {durationText(p.contract_duration_months)}
                        </div>
                      ) : null}
                    </td>
                    <td style={tdStyle}>
                      <button type="button" className="button" onClick={() => setOpenId(p.id)}>
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {addOpen && (
        <Modal onClose={() => !adding && setAddOpen(false)}>
          <form onSubmit={handleAdd}>
            <h2>Add property</h2>
            {addError && (
              <p role="alert" className="error">
                {addError}
              </p>
            )}
            <Field label="House / property name *">
              <input
                className="input"
                value={addForm.name}
                onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
              />
            </Field>
            <Field label="Location *">
              <input
                className="input"
                value={addForm.location}
                onChange={(e) => setAddForm({ ...addForm, location: e.target.value })}
              />
            </Field>
            <Field label="Plot number">
              <input
                className="input"
                value={addForm.plot_number}
                onChange={(e) => setAddForm({ ...addForm, plot_number: e.target.value })}
              />
            </Field>
            <Field label="Notes">
              <textarea
                className="input"
                rows={2}
                value={addForm.notes}
                onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })}
              />
            </Field>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="button" disabled={adding}>
                {adding ? "Saving..." : "Save Property"}
              </button>
              <button
                type="button"
                className="button button-secondary"
                disabled={adding}
                onClick={() => setAddOpen(false)}
              >
                Cancel
              </button>
            </div>
            <small style={{ display: "block", marginTop: 10 }}>
              After saving, use Manage to add the tenant and the contract.
            </small>
          </form>
        </Modal>
      )}

      {openId && (
        <PropertyModal
          key={openId}
          propertyId={openId}
          notify={notify}
          onChanged={() => load(false)}
          onClose={() => setOpenId(null)}
          onPreview={(src, title) => setPreview({ src, title })}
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

// ------------------------------------------------------------
// styles
// ------------------------------------------------------------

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
  borderRadius: 10,
  padding: 18,
  marginTop: 20,
};

const sectionHeader: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 12,
  marginBottom: 14,
};

const subFormStyle: CSSProperties = {
  background: "var(--soft)",
  border: "1px solid var(--line)",
  borderRadius: 8,
  padding: 16,
  marginBottom: 16,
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
