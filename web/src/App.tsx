import { useState } from "react";
import { NavLink, Route, Routes, useNavigate } from "react-router-dom";
import { IconDashboard, IconDiscover, IconLibrary, IconDownload, IconTasks, IconProjects, IconStar, IconReview, IconStats, IconSettings, IconSun, IconMoon } from "./components/Icons";
import { useTheme } from "./state/theme";
import { apiMode } from "./api/client";
import DashboardPage from "./pages/DashboardPage";
import DiscoverPage from "./pages/DiscoverPage";
import LibraryPage from "./pages/LibraryPage";
import AssetDetailPage from "./pages/AssetDetailPage";
import DownloadsPage from "./pages/DownloadsPage";
import TasksPage from "./pages/TasksPage";
import ProjectsPage from "./pages/ProjectsPage";
import ProjectDetailPage from "./pages/ProjectDetailPage";
import CollectionsPage from "./pages/CollectionsPage";
import ReviewPage from "./pages/ReviewPage";
import StatsPage from "./pages/StatsPage";
import SettingsPage from "./pages/SettingsPage";

const NAVS = [
  { to: "/", label: "仪表盘", icon: IconDashboard, end: true },
  { to: "/discover", label: "在线发现", icon: IconDiscover },
  { to: "/assets", label: "资产库", icon: IconLibrary },
  { to: "/downloads", label: "下载中心", icon: IconDownload },
  { to: "/tasks", label: "采集任务", icon: IconTasks },
  { to: "/projects", label: "游戏项目", icon: IconProjects },
  { to: "/collections", label: "收藏集合", icon: IconStar },
  { to: "/review", label: "授权审核", icon: IconReview },
  { to: "/stats", label: "数据统计", icon: IconStats },
  { to: "/settings", label: "系统设置", icon: IconSettings },
];

export default function App() {
  const { theme, toggle } = useTheme();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const live = apiMode() === "live";
  return (
    <div className="gh-app">
      <aside className="gh-nav">
        <div className="gh-logo" title="GameAsset Hub">GA<span>Hub</span></div>
        <nav className="gh-navlist" aria-label="主导航">
          {NAVS.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `gh-navitem${isActive ? " active" : ""}`} title={n.label}>
              <n.icon />
              <span className="nav-label">{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="gh-navfoot">
          <span className={`apibadge ${live ? "ok" : "mock"}`} data-tip={live ? "已连接后端 /api/v1" : "契约 Mock 模式（联调后切换）"}>{live ? "API" : "MOCK"}</span>
        </div>
      </aside>
      <header className="gh-topbar">
        <form className="gh-searchbox" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/assets?q=${encodeURIComponent(q.trim())}`); }}>
          <input className="gh-searchinput" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索资产：名称 / 标签 / SHA256…" aria-label="全局搜索" />
        </form>
        <button className="gh-iconbtn" onClick={toggle} aria-label="切换深浅主题" data-tip={theme === "dark" ? "切换到浅色" : "切换到深色"}>
          {theme === "dark" ? <IconSun /> : <IconMoon />}
        </button>
      </header>
      <main className="gh-main">
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/discover" element={<DiscoverPage />} />
          <Route path="/assets" element={<LibraryPage />} />
          <Route path="/assets/:id" element={<AssetDetailPage />} />
          <Route path="/downloads" element={<DownloadsPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:id" element={<ProjectDetailPage />} />
          <Route path="/collections" element={<CollectionsPage />} />
          <Route path="/review" element={<ReviewPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}
