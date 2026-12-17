import { Route, Routes } from 'react-router';
import { Header } from './components/Header';
import { HeaderActionProvider } from './components/HeaderAction';
import CreatePage from './pages/CreatePage';
import ViewerPage from './pages/ViewerPage';
import LinksPage from './pages/LinksPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <HeaderActionProvider>
      <Header />
      <main className="container page">
        <Routes>
          <Route path="/" element={<CreatePage />} />
          <Route path="/s/:id" element={<ViewerPage />} />
          <Route path="/links" element={<LinksPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </HeaderActionProvider>
  );
}
