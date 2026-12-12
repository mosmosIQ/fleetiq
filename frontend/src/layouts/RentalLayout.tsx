import { useEffect, useState } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { ArrowLeft, Building2, LogOut } from "lucide-react";

import { getRentalAccess } from "../services/rentalService";

/**
 * Property Rentals lives in its own space: its own header, no fleet menu.
 * It is reached from the button on the FleetIQ dashboard.
 */
export default function RentalLayout() {
  const navigate = useNavigate();
  const [allowed, setAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;

    getRentalAccess()
      .then((ok) => {
        if (!active) return;
        if (ok) setAllowed(true);
        else navigate("/company-admin", { replace: true });
      })
      .catch(() => {
        if (active) navigate("/company-admin", { replace: true });
      });

    return () => {
      active = false;
    };
  }, [navigate]);

  function handleLogout() {
    localStorage.removeItem("token");
    navigate("/login");
  }

  return (
    <div className="rental-shell">
      <header className="rental-bar">
        <div className="rental-brand">
          <span className="rental-brand-mark">
            <Building2 size={18} />
          </span>
          Property Rentals
        </div>

        <div className="rental-bar-actions">
          <button
            type="button"
            className="rental-bar-button"
            onClick={() => navigate("/company-admin")}
          >
            <ArrowLeft size={16} />
            Back to FleetIQ
          </button>
          <button type="button" className="rental-bar-button" onClick={handleLogout}>
            <LogOut size={16} />
            Log out
          </button>
        </div>
      </header>

      <main className="rental-main">
        {allowed ? <Outlet /> : <p>Opening Property Rentals...</p>}
      </main>
    </div>
  );
}
