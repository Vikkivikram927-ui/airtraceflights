import React, { useState } from "react";
import "./Navbar.css";

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState("");

  const handleSearch = (e) => {
    e.preventDefault();

    if (!search.trim()) return;

    console.log("Searching flight:", search);
    // Connect your flight search API here
  };

  return (
    <nav className="navbar">

      {/* Logo */}
      <div className="nav-logo">
        <span className="logo-icon">✈️</span>
        <h2>AirTrace</h2>
      </div>

      
      <div className={`nav-links ${menuOpen ? "active" : ""}`}>
        <a href="#home" onClick={() => setMenuOpen(false)}>
          Home
        </a>

        <a href="#live-flights" onClick={() => setMenuOpen(false)}>
          Live Flights
        </a>

        <a href="#airports" onClick={() => setMenuOpen(false)}>
          Airports
        </a>

        <a href="#about" onClick={() => setMenuOpen(false)}>
          About
        </a>
      </div>

      {/* Search bar */}
      <form className="nav-search" onSubmit={handleSearch}>
        <span>⌕</span>

        <input
          type="text"
          placeholder="Search flight or airport..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <button type="submit">Search</button>
      </form>

      {/* Live status */}
      <div className="live-status">
        <span className="live-dot"></span>
        <span>Live</span>
      </div>

      {/* Mobile menu */}
      <button
        className="menu-toggle"
        onClick={() => setMenuOpen(!menuOpen)}
        aria-label="Toggle navigation menu"
        aria-expanded={menuOpen}
      >
        {menuOpen ? "✕" : "☰"}
      </button>

    </nav>
  );
}

export default Navbar