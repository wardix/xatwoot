import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuthStore } from "./store/useAuthStore.ts";
import { AppLayout } from "./components/AppLayout.tsx";
import { LoginPage } from "./pages/LoginPage.tsx";
import { DashboardPage } from "./pages/DashboardPage.tsx";
import { SettingsPage } from "./pages/SettingsPage.tsx";
import { AgentInboxPage } from "./pages/AgentInboxPage.tsx";
import "./inbox.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const token = useAuthStore((state) => state.token);
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

import { HelpCenterPage } from "./pages/HelpCenterPage.tsx";
import CampaignsPage from "./pages/CampaignsPage.tsx";
import TeamsSettingsPage from "./pages/TeamsSettingsPage.tsx";
import DialogflowSettingsPage from "./pages/DialogflowSettingsPage.tsx";
import WebhookSubscriptionsPage from "./pages/WebhookSubscriptionsPage.tsx";
import ReportsAnalyticsPage from "./pages/ReportsAnalyticsPage.tsx";
import AICopilotToolsPage from "./pages/AICopilotToolsPage.tsx";

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/helpcenter/:accountId?" element={<HelpCenterPage />} />
          <Route path="/campaigns" element={<CampaignsPage />} />
          <Route path="/settings/teams" element={<TeamsSettingsPage />} />
          <Route path="/settings/dialogflow" element={<DialogflowSettingsPage />} />
          <Route path="/settings/webhooks" element={<WebhookSubscriptionsPage />} />
          <Route path="/reports" element={<ReportsAnalyticsPage />} />
          <Route path="/settings/ai-copilot" element={<AICopilotToolsPage />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="inbox" element={<AgentInboxPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
