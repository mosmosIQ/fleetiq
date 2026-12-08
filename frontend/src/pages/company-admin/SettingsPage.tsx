import { useEffect, useState } from "react";
import ChangePasswordCard from "../../components/ChangePasswordCard";
import {
  CompanyUser,
  createCompanyUser,
  deactivateCompanyUser,
  listCompanyUsers,
  reactivateCompanyUser
} from "../../services/userService";

export default function SettingsPage() {
  const [users, setUsers] = useState<CompanyUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    full_name: "",
    email: "",
    password: "Admin@12345"
  });

  async function loadSettings() {
    try {
      setLoading(true);

      setUsers(await listCompanyUsers());
    } catch (err: any) {
      console.error(err);
      setError(
        err?.response?.data?.message ||
          "Failed to load company settings."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSettings();
  }, []);

  function updateField(field: keyof typeof form, value: string) {
    setForm((prev) => ({
      ...prev,
      [field]: value
    }));
  }

  async function handleCreateUser(event: React.FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError("");

    try {
      await createCompanyUser(form);

      setForm({
        full_name: "",
        email: "",
        password: "Admin@12345"
      });

      await loadSettings();
    } catch (err: any) {
      console.error(err);
      setError(
        err?.response?.data?.message ||
          "Failed to create Company Admin user."
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleDeactivate(userId: string) {
    const confirmed = window.confirm(
      "Are you sure you want to deactivate this user?"
    );

    if (!confirmed) {
      return;
    }

    try {
      setError("");
      await deactivateCompanyUser(userId);
      await loadSettings();
    } catch (err: any) {
      console.error(err);
      setError(
        err?.response?.data?.message ||
          "Failed to deactivate user."
      );
    }
  }

  async function handleReactivate(userId: string) {
    try {
      setError("");
      await reactivateCompanyUser(userId);
      await loadSettings();
    } catch (err: any) {
      console.error(err);
      setError(
        err?.response?.data?.message ||
          "Failed to reactivate user."
      );
    }
  }

  if (loading) {
    return (
      <div className="page">
        <h1>Settings</h1>
        <div className="card">Loading settings...</div>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Settings</h1>
      <p>Your password and the people who can sign in to this company.</p>

      {error && (
        <p className="error">
          {error}
        </p>
      )}

      <ChangePasswordCard />

      <form
        className="card"
        onSubmit={handleCreateUser}
        style={{ marginBottom: 24 }}
      >
        <h2>Add Company Admin User</h2>

        <div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
          <div>
            <label>Full Name</label>
            <input
              className="input"
              value={form.full_name}
              onChange={(e) => updateField("full_name", e.target.value)}
              required
            />
          </div>

          <div>
            <label>Email</label>
            <input
              className="input"
              type="email"
              value={form.email}
              onChange={(e) => updateField("email", e.target.value)}
              required
            />
          </div>

          <div>
            <label>Temporary Password</label>
            <input
              className="input"
              value={form.password}
              onChange={(e) => updateField("password", e.target.value)}
              required
            />
          </div>
        </div>

        <br />

        <button className="button" type="submit" disabled={creating}>
          {creating ? "Creating..." : "Add User"}
        </button>
      </form>

      <div className="card">
        <h2>Company Admin Users</h2>

        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Name</th>
              <th style={thStyle}>Email</th>
              <th style={thStyle}>Status</th>
              <th style={thStyle}>Created</th>
              <th style={thStyle}>Action</th>
            </tr>
          </thead>

          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td style={tdStyle}>{user.full_name}</td>
                <td style={tdStyle}>{user.email}</td>
                <td style={tdStyle}>
                  {user.is_active ? "Active" : "Inactive"}
                </td>
                <td style={tdStyle}>
                  {new Date(user.created_at).toLocaleDateString()}
                </td>
                <td style={tdStyle}>
                  {user.is_active ? (
                    <button
                      className="button button-danger"
                      type="button"
                      onClick={() => handleDeactivate(user.id)}
                    >
                      Deactivate
                    </button>
                  ) : (
                    <button
                      className="button button-secondary"
                      type="button"
                      onClick={() => handleReactivate(user.id)}
                    >
                      Reactivate
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {users.length === 0 && (
          <p>No Company Admin users found.</p>
        )}
      </div>
    </div>
  );
}

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "10px",
  borderBottom: "1px solid var(--line)"
};

const tdStyle: React.CSSProperties = {
  padding: "10px",
  borderBottom: "1px solid var(--line)"
};
