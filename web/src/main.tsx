import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { App } from "./App";
import { AtlasView } from "./routes/Atlas";
import { CardView } from "./routes/Card";
import { CompareView } from "./routes/Compare";
import { FilmView } from "./routes/Film";
import { GroupView } from "./routes/Group";
import { GroupsView } from "./routes/Groups";
import { LibraryView } from "./routes/Library";
import { NotFound } from "./routes/NotFound";
import { PageError } from "./routes/PageError";
import { StatusView } from "./routes/Status";
import { TrendsView } from "./routes/Trends";
import { SelectionProvider } from "./selection";
import "./theme.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
});

const router = createBrowserRouter([
  { path: "/films/:id/card", element: <CardView /> },
  {
    path: "/",
    element: <App />,
    errorElement: <PageError />,
    children: [
      {
        errorElement: <PageError />,
        children: [
      { index: true, element: <LibraryView /> },
      { path: "films/:id", element: <FilmView /> },
      { path: "compare", element: <CompareView /> },
      { path: "groups", element: <GroupsView /> },
      { path: "groups/:id", element: <GroupView /> },
      { path: "atlas", element: <AtlasView /> },
      { path: "trends", element: <TrendsView /> },
      { path: "status", element: <StatusView /> },
      { path: "*", element: <NotFound /> },
        ],
      },
    ],
  },
]);

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SelectionProvider>
        <RouterProvider router={router} />
      </SelectionProvider>
    </QueryClientProvider>
  </StrictMode>,
);
