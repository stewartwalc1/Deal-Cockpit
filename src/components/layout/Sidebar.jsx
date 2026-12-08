import { NavLink, useMatch } from 'react-router-dom';
import { STAGES } from '../../data/deals.js';

const linkClass = ({ isActive }) =>
  `block rounded-md px-3 py-2 text-sm font-medium transition-colors ${
    isActive ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
  }`;

export default function Sidebar({ open, onClose }) {
  const dealMatch = useMatch('/deal/:dealId/*');
  const dealId = dealMatch?.params.dealId;

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={onClose} />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 transform bg-brand-900 transition-transform lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center px-6 text-sm font-bold uppercase tracking-widest text-white">
          GEP
        </div>
        <nav className="space-y-6 px-3 py-4" onClick={onClose}>
          <div className="space-y-1">
            <NavLink to="/" end className={linkClass}>Deals Dashboard</NavLink>
            <NavLink to="/new" className={linkClass}>New Proposal</NavLink>
          </div>

          {dealId && (
            <div>
              <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Deal {dealId}
              </p>
              <div className="space-y-1">
                {STAGES.map((stage) => (
                  <NavLink key={stage.key} to={`/deal/${dealId}/${stage.key}`} className={linkClass}>
                    {stage.label}
                  </NavLink>
                ))}
              </div>
            </div>
          )}
        </nav>
      </aside>
    </>
  );
}
