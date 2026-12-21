import { useTranslation } from "react-i18next";
import { Route, Routes } from "react-router-dom";

import Layout from "./components/Layout";
import { MedicationsProvider } from "./lib/medications";
import AboutPage from "./routes/AboutPage";
import CheckPage from "./routes/CheckPage";
import HomePage from "./routes/HomePage";
import InsightsPage from "./routes/InsightsPage";
import LivePage from "./routes/LivePage";
import MedicinePage from "./routes/MedicinePage";
import PackPage from "./routes/PackPage";
import ResultsPage from "./routes/ResultsPage";
import SavedPage from "./routes/SavedPage";
import SharePage from "./routes/SharePage";
import ScanPage from "./routes/ScanPage";

function NotFound() {
  const { t } = useTranslation();
  return <p className="py-8 text-center">{t("notFound")}</p>;
}

export default function App() {
  return (
    <MedicationsProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="check" element={<CheckPage />} />
          <Route path="results" element={<ResultsPage />} />
          <Route path="scan" element={<ScanPage />} />
          <Route path="medicine" element={<MedicinePage />} />
          <Route path="medicine/:rxcui" element={<MedicinePage />} />
          <Route path="insights" element={<InsightsPage />} />
          <Route path="saved" element={<SavedPage />} />
          <Route path="live" element={<LivePage />} />
          <Route path="pack" element={<PackPage />} />
          <Route path="share" element={<SharePage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </MedicationsProvider>
  );
}
