# Multi-Stop Route Optimizer (Core Engine)

A high-performance backend routing engine designed to calculate the shortest paths and optimize multi-stop journeys using real-world map data. This repository serves as the "brain" of the operation, handling complex graph traversals and geographic computations.

## Versatility
This backend is designed as a standalone API. Because it communicates via standard JSON, it can power any frontend interface, including:
* **Web Applications** (React, Vue, Angular)
* **Mobile Apps** (React Native, Flutter, Swift)
* **Widgets & Dashboards**
* **Chrome Extensions**
* **Desktop Tools**

## Technology Stack
* **Runtime:** Node.js
* **Framework:** Express.js
* **Data Source:** OpenStreetMap (OSM) via `.pbf` extracts
* **Algorithms:** A* (A-Star) Search, Haversine Formula, and Heuristic-based TSP Solvers

---

## Roadmap & Development Phases

The project is structured into five distinct phases to ensure scalability and robustness:

### Phase 1: The Engine (Data Parsing & Point-to-Point Navigation)
The foundation of the project. This involves downloading raw `.pbf` map data, parsing it into a mathematical Adjacency List (Graph) stored in MongoDB, and implementing the A* algorithm. The result is a functioning API that returns the shortest path between any two coordinates.

### Phase 2: Multi-Stop Optimization
Solving the "Traveling Salesperson Problem" (TSP). The engine will not just find paths, but determine the most efficient *order* to visit multiple locations (e.g., A → C → B → D).

### Phase 3: User Preferences (Constraint Routing)
Adding intelligence to the pathfinding. Implementing dynamic weights to prioritize fuel efficiency, avoid tolls, or prefer highways based on custom user parameters.

### Phase 4: Spatial Awareness (Nearby POIs)
Integrating spatial queries to identify Points of Interest (POIs) like fuel stations or restaurants within a specific buffer distance of the calculated route.

---

## Getting Started

### Prerequisites
* [Node.js](https://nodejs.org/) (v16 or higher recommended)
* npm (comes with Node.js)

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Ankit-karoriya/multi-stop-route-optimizer
   ```
2. **Navigate to the directory:**
   ```bash
   cd multi-stop-route-optimizer
   ```
3. **Install dependencies:**
    ```bash
   npm install
   ```
4. **Run Seed File:**
   ```bash
   npm run seed
   ```
5. **Start the development server**
    ```bash
    npm run dev
    ```
The backend will typically be accessible at http://localhost:5000 (or your configured port).

---
## Data Notice
This project uses OpenStreetMap data. For local development, ensure you have the relevant `.osm.pbf` file for your target region placed in the data directory (instructions for specific regions can be found in the documentation).