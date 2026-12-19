import { createBrowserRouter, RouterProvider } from "react-router-dom";
import Home from "./pages/Home";
import MapPage from "./pages/MapPage";

const router = createBrowserRouter([

  {
    path: "/",
    element: <MapPage />,
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}