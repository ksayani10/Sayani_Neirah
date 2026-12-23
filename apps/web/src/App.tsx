import { Navigate, Route, Routes } from 'react-router-dom';
import { Header } from './components/Header';
import CataloguePage from './pages/CataloguePage';
import CustomersPage from './pages/CustomersPage';
import DemoPage from './pages/DemoPage';
import InvoiceDetailPage from './pages/InvoiceDetailPage';
import InvoicesPage from './pages/InvoicesPage';
import LoginPage from './pages/LoginPage';
import NewQuotePage from './pages/NewQuotePage';
import PrintInvoicePage from './pages/PrintInvoicePage';
import QuoteDetailPage from './pages/QuoteDetailPage';
import QuotesPage from './pages/QuotesPage';

export function App() {
  return (
    <>
      <Header />
      <main className="container">
        <Routes>
          <Route path="/" element={<Navigate to="/quotes" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/quotes" element={<QuotesPage />} />
          <Route path="/quotes/new" element={<NewQuotePage />} />
          <Route path="/quotes/:id" element={<QuoteDetailPage />} />
          <Route path="/invoices" element={<InvoicesPage />} />
          <Route path="/invoices/:id" element={<InvoiceDetailPage />} />
          <Route path="/invoices/:id/print" element={<PrintInvoicePage />} />
          <Route path="/customers" element={<CustomersPage />} />
          <Route path="/catalogue" element={<CataloguePage />} />
          <Route path="/demo" element={<DemoPage />} />
          <Route path="*" element={<p className="muted">Page not found.</p>} />
        </Routes>
      </main>
    </>
  );
}
