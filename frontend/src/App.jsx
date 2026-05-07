import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import './App.css';
import heroImage from './assets/hero.png';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_BASE,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('leave_token');
  config.headers = config.headers || {};

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

const initialAuthState = {
  name: '',
  email: '',
  password: '',
  role: 'employee',
};

const initialLeaveState = {
  leaveType: 'casual',
  startDate: '',
  endDate: '',
  reason: '',
};

const navItems = [
  { id: 'overview', label: 'Overview' },
  { id: 'apply', label: 'Apply Leave' },
  { id: 'requests', label: 'Requests' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'admin', label: 'Admin Review' },
];

const defaultRequestFilters = {
  search: '',
  leaveType: 'all',
  status: 'all',
  sort: 'newest',
};

const leaveTypeLabelMap = {
  all: 'All Types',
  casual: 'Casual',
  sick: 'Sick',
  earned: 'Earned',
};

const statusLabelMap = {
  all: 'All Status',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

const sortLabelMap = {
  newest: 'Newest',
  oldest: 'Oldest',
};

function toLeaveQueryParams(filters) {
  const params = {};

  if (filters.search?.trim()) {
    params.search = filters.search.trim();
  }

  if (filters.leaveType && filters.leaveType !== 'all') {
    params.leaveType = filters.leaveType;
  }

  if (filters.status && filters.status !== 'all') {
    params.status = filters.status;
  }

  if (filters.sort) {
    params.sort = filters.sort;
  }

  return params;
}

function cycleValue(current, values) {
  const index = values.indexOf(current);
  return values[(index + 1) % values.length];
}

function App() {
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState(initialAuthState);
  const [leaveForm, setLeaveForm] = useState(initialLeaveState);
  const [reviewNote, setReviewNote] = useState('Looks good to me.');
  const [currentUser, setCurrentUser] = useState(null);
  const [summary, setSummary] = useState(null);
  const [leaves, setLeaves] = useState([]);
  const [requestFilters, setRequestFilters] = useState(defaultRequestFilters);
  const [activeTab, setActiveTab] = useState('overview');
  const [editingLeaveId, setEditingLeaveId] = useState(null);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(() => Boolean(localStorage.getItem('leave_token')));
  const [saving, setSaving] = useState(false);

  const isAdmin = currentUser?.role === 'admin';

  const loadWorkspace = useCallback(async (profile, filters = defaultRequestFilters) => {
    if (!profile) {
      return;
    }

    const leaveEndpoint = profile.role === 'admin' ? '/leave/all' : '/leave/my';

    const [summaryResponse, leavesResponse] = await Promise.all([
      api.get('/dashboard/summary'),
      api.get(leaveEndpoint, { params: toLeaveQueryParams(filters) }),
    ]);

    setSummary(summaryResponse.data);
    setLeaves(leavesResponse.data);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('leave_token');
    if (!token) {
      return;
    }

    const bootstrap = async () => {
      try {
        const sessionResponse = await api.get('/auth/me');
        setCurrentUser(sessionResponse.data);
        await loadWorkspace(sessionResponse.data);
      } catch {
        localStorage.removeItem('leave_token');
        localStorage.removeItem('leave_user');
      } finally {
        setBootstrapping(false);
      }
    };

    bootstrap();
  }, [loadWorkspace]);

  useEffect(() => {
    if (currentUser) {
      document.title = `${currentUser.name} — Dashboard | LeaveFlow`;
      const meta = document.querySelector('meta[name="description"]');
      if (meta) {
        meta.setAttribute('content', `Dashboard for ${currentUser.name} — manage leaves, approvals, and balances.`);
      }
    } else {
      document.title = 'Leave Management System - Manage Employee Leaves & Approvals';
    }
  }, [currentUser]);

  const visibleTabs = useMemo(() => {
    return navItems.filter((item) => (item.id !== 'admin' || isAdmin) && (item.id !== 'apply' || !isAdmin));
  }, [isAdmin]);

  function storeSession(payload) {
    localStorage.setItem('leave_token', payload.token);
    localStorage.setItem('leave_user', JSON.stringify(payload.user));
    setCurrentUser(payload.user);
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    setSaving(true);

    try {
      const endpoint = authMode === 'register' ? '/auth/register' : '/auth/login';
      const payload =
        authMode === 'register'
          ? {
              name: authForm.name,
              email: authForm.email,
              password: authForm.password,
              role: authForm.role,
            }
          : {
              email: authForm.email,
              password: authForm.password,
            };

      const response = await api.post(endpoint, payload);
      storeSession(response.data);
      await loadWorkspace(response.data.user, requestFilters);
      setActiveTab('overview');
      toast.success(authMode === 'register' ? 'Account created' : 'Logged in successfully');
    } catch (error) {
      const message = error.response?.data?.message || 'Authentication failed';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleLeaveSubmit(event) {
    event.preventDefault();
    setSaving(true);

    try {
      const isEditing = Boolean(editingLeaveId);
      const request = isEditing
        ? api.put(`/leave/${editingLeaveId}`, leaveForm)
        : api.post('/leave/apply', leaveForm);

      await request;
      setLeaveForm(initialLeaveState);
      setEditingLeaveId(null);
      await loadWorkspace(currentUser, requestFilters);
      setConfirmVisible(true);
      setTimeout(() => setConfirmVisible(false), 2000);
      toast.success(isEditing ? 'Leave request updated' : 'Leave request submitted');
      setActiveTab('requests');
    } catch (error) {
      const message = error.response?.data?.message || 'Could not submit leave request';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleReview(leaveId, status) {
    setSaving(true);

    try {
      await api.put(`/leave/${leaveId}/status`, {
        status,
        adminComment: reviewNote,
      });
      await loadWorkspace(currentUser, requestFilters);
      toast.success(`Request ${status}`);
    } catch (error) {
      const message = error.response?.data?.message || 'Could not update request';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  function handleEditLeave(leave) {
    setEditingLeaveId(leave._id);
    setLeaveForm({
      leaveType: leave.leaveType,
      startDate: String(leave.startDate).slice(0, 10),
      endDate: String(leave.endDate).slice(0, 10),
      reason: leave.reason,
    });
    setActiveTab('apply');
  }

  async function handleDeleteLeave(leaveId) {
    const confirmed = window.confirm('Delete this leave request?');
    if (!confirmed) {
      return;
    }

    setSaving(true);

    try {
      await api.delete(`/leave/${leaveId}`);
      if (editingLeaveId === leaveId) {
        setEditingLeaveId(null);
        setLeaveForm(initialLeaveState);
      }
      await loadWorkspace(currentUser, requestFilters);
      toast.success('Leave request deleted');
    } catch (error) {
      const message = error.response?.data?.message || 'Could not delete request';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  function logout() {
    localStorage.removeItem('leave_token');
    localStorage.removeItem('leave_user');
    setCurrentUser(null);
    setSummary(null);
    setLeaves([]);
    setRequestFilters(defaultRequestFilters);
    setEditingLeaveId(null);
    setConfirmVisible(false);
    setLeaveForm(initialLeaveState);
    setAuthForm(initialAuthState);
    setActiveTab('overview');
  }

  function refreshWorkspace(nextFilters) {
    if (!currentUser) {
      return;
    }

    setRequestFilters(nextFilters);
    void loadWorkspace(currentUser, nextFilters);
  }

  function handleSearchChange(value) {
    refreshWorkspace({ ...requestFilters, search: value });
  }

  function handleLeaveTypeToggle() {
    refreshWorkspace({
      ...requestFilters,
      leaveType: cycleValue(requestFilters.leaveType, ['all', 'casual', 'sick', 'earned']),
    });
  }

  function handleStatusToggle() {
    refreshWorkspace({
      ...requestFilters,
      status: cycleValue(requestFilters.status, ['all', 'pending', 'approved', 'rejected']),
    });
  }

  function handleAppliedDateToggle() {
    refreshWorkspace({
      ...requestFilters,
      sort: cycleValue(requestFilters.sort, ['newest', 'oldest']),
    });
  }

  function handleSeeAll() {
    setActiveTab('requests');
  }

  if (bootstrapping) {
    return (
      <div className="app-shell loading-shell">
        <div className="loading-card">
          <div className="loading-ring" />
          <p>Loading LeaveFlow...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 2500,
          style: {
            background: '#101827',
            color: '#f8fafc',
            border: '1px solid rgba(148, 163, 184, 0.22)',
          },
        }}
      />
      <ConfirmModal visible={confirmVisible} />

      {currentUser ? (
        <DashboardShell
          user={currentUser}
          summary={summary}
          leaves={leaves}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          visibleTabs={visibleTabs}
          requestFilters={requestFilters}
          onSearchChange={handleSearchChange}
          onLeaveTypeToggle={handleLeaveTypeToggle}
          onStatusToggle={handleStatusToggle}
          onAppliedDateToggle={handleAppliedDateToggle}
          onSeeAll={handleSeeAll}
          editingLeaveId={editingLeaveId}
          leaveForm={leaveForm}
          setLeaveForm={setLeaveForm}
          handleLeaveSubmit={handleLeaveSubmit}
          onEditLeave={handleEditLeave}
          onDeleteLeave={handleDeleteLeave}
          reviewNote={reviewNote}
          setReviewNote={setReviewNote}
          handleReview={handleReview}
          logout={logout}
          saving={saving}
        />
      ) : (
        <AuthScreen
          authMode={authMode}
          setAuthMode={setAuthMode}
          authForm={authForm}
          setAuthForm={setAuthForm}
          handleAuthSubmit={handleAuthSubmit}
          saving={saving}
        />
      )}
    </div>
  );
}

function AuthScreen({ authMode, setAuthMode, authForm, setAuthForm, handleAuthSubmit, saving }) {
  return (
    <div className="auth-layout">
      <section className="auth-hero panel">
        <div className="hero-rail">
          <div className="hero-brand">
            <span className="hero-dot" />
            <strong>Leave Management System</strong>
          </div>
          <div className="hero-art-frame">
            <img src={heroImage} alt="Leave management illustration" className="hero-art" />
          </div>
        </div>

        <div className="hero-copy">
          <h1>Manage leaves effortlessly.</h1>
          <p>
            Apply for leave, track balance, and handle approvals in one clean workspace built for
            employee and admin flow.
          </p>

          <div className="hero-flow compact">
            <div>
              <span>Employee</span>
              <strong>Apply leave</strong>
            </div>
            <div>
              <span>Status</span>
              <strong>Pending review</strong>
            </div>
            <div>
              <span>Admin</span>
              <strong>Approve / Reject</strong>
            </div>
          </div>

          <div className="hero-footnote">Demo admin: admin@leaveflow.com / admin123</div>
        </div>
      </section>

      <section className="auth-card panel">
        <div className="auth-header">
          <div>
            <span className="auth-kicker">Welcome back</span>
            <h2>{authMode === 'register' ? 'Create account' : 'Sign in to continue'}</h2>
          </div>
        </div>

        <div className="auth-switch">
          <button
            type="button"
            className={authMode === 'login' ? 'tab active' : 'tab'}
            onClick={() => setAuthMode('login')}
          >
            Login
          </button>
          <button
            type="button"
            className={authMode === 'register' ? 'tab active' : 'tab'}
            onClick={() => setAuthMode('register')}
          >
            Register
          </button>
        </div>

        <div className="auth-role-switch">
          <button
            type="button"
            className={authForm.role === 'employee' ? 'role-card active' : 'role-card'}
            onClick={() => setAuthForm({ ...authForm, role: 'employee' })}
          >
            <span>Employee</span>
            <strong>Apply leave</strong>
          </button>
          <button
            type="button"
            className={authForm.role === 'admin' ? 'role-card active' : 'role-card'}
            onClick={() => setAuthForm({ ...authForm, role: 'admin' })}
          >
            <span>Admin</span>
            <strong>Review requests</strong>
          </button>
        </div>

        <form className="auth-form" onSubmit={handleAuthSubmit}>
          {authMode === 'register' && (
            <label className="field">
              <span>Name</span>
              <input
                value={authForm.name}
                onChange={(event) => setAuthForm({ ...authForm, name: event.target.value })}
                placeholder="Your name"
                required
              />
            </label>
          )}

          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={authForm.email}
              onChange={(event) => setAuthForm({ ...authForm, email: event.target.value })}
              placeholder="name@company.com"
              required
            />
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={authForm.password}
              onChange={(event) => setAuthForm({ ...authForm, password: event.target.value })}
              placeholder="••••••••"
              required
            />
          </label>

          {authMode === 'register' && (
            <label className="field">
              <span>Role</span>
              <select
                value={authForm.role}
                onChange={(event) => setAuthForm({ ...authForm, role: event.target.value })}
              >
                <option value="employee">Employee</option>
                <option value="admin">Admin</option>
              </select>
            </label>
          )}

          <button type="submit" className="primary-btn" disabled={saving}>
            {saving ? 'Please wait...' : authMode === 'register' ? 'Create account' : 'Login'}
          </button>
        </form>
      </section>
    </div>
  );
}

function DashboardShell({
  user,
  summary,
  leaves,
  activeTab,
  setActiveTab,
  visibleTabs,
  requestFilters,
  onSearchChange,
  onLeaveTypeToggle,
  onStatusToggle,
  onAppliedDateToggle,
  onSeeAll,
  editingLeaveId,
  leaveForm,
  setLeaveForm,
  handleLeaveSubmit,
  onEditLeave,
  onDeleteLeave,
  reviewNote,
  setReviewNote,
  handleReview,
  logout,
  saving,
}) {
  const isAdmin = user.role === 'admin';
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="dashboard-layout">
      <aside className="sidebar panel" role="navigation" aria-label="Main navigation">
        <div className="sidebar-top">
          <div className="brand-row">
            <div className="brand-mark">L</div>
            <div>
              <h2>LMS.</h2>
              <p>Leave management</p>
            </div>
          </div>
        </div>
        <button className="hamburger toolbar-btn ghost" aria-label="Open navigation" onClick={() => setDrawerOpen(true)}>☰</button>
        <nav className="nav-list" aria-label="Primary navigation">
          {visibleTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={activeTab === tab.id ? 'nav-item active' : 'nav-item'}
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={activeTab === tab.id}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="profile-chip">
            <span className="profile-avatar">{user.name?.charAt(0)?.toUpperCase()}</span>
            <div>
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </div>
          </div>
          <button type="button" className="secondary-btn danger" onClick={logout}>
            Logout
          </button>
        </div>
      </aside>

      {/* Mobile nav drawer */}
      <div className={`nav-drawer ${drawerOpen ? 'show' : ''}`} role="dialog" aria-label="Mobile navigation">
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center'}}>
          <div className="brand-row">
            <div className="brand-mark">L</div>
            <div>
              <h2>LMS.</h2>
            </div>
          </div>
          <button className="toolbar-btn ghost" onClick={() => setDrawerOpen(false)} aria-label="Close navigation">✕</button>
        </div>
        <nav className="nav-list">
          {visibleTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={activeTab === tab.id ? 'nav-item active' : 'nav-item'}
              onClick={() => { setActiveTab(tab.id); setDrawerOpen(false); }}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <main className="dashboard-main" role="main">
        <section className="top-banner panel" role="banner">
          <div className="top-copy">
            <h1>Welcome, {user.name}!</h1>
            <p>Dashboard</p>
          </div>

            <div className="top-actions" aria-label="Top actions">
              {!isAdmin && (
                <button type="button" className="toolbar-btn primary" aria-label="Create new application" onClick={() => setActiveTab('apply')}>+ Create New Application</button>
              )}
              {isAdmin && (
                <div style={{minWidth: 8}} />
              )}
            <button type="button" className="toolbar-btn ghost" aria-label="Notifications">🔔</button>
            <div className="user-pill">
              <div className="profile-avatar small">{user.name?.charAt(0)?.toUpperCase()}</div>
              <div>
                <strong>{user.name}</strong>
                <small>{user.email}</small>
              </div>
            </div>
          </div>
        </section>

        <section className="stats-grid">
          <StatCard label="Annual Leaves" value={summary?.summary?.leaveBalance ?? user.leaveBalance} total="12" tone="blue" />
          <StatCard label="Medical Leaves" value={summary?.summary?.approvedCount ?? 0} total="12" tone="green" />
          <StatCard label="Casual Leaves" value={summary?.summary?.pendingCount ?? 0} total="12" tone="violet" />
          <StatCard label="Unpaid Leaves" value={summary?.summary?.rejectedCount ?? 0} total="12" tone="orange" />
        </section>

        <section className="overview-grid">
          <article className="panel content-card chart-card wide-chart">
            <div className="section-head chart-head">
              <div>
                <span className="section-kicker">Employee Leave Trend</span>
                <h3>Leave trend analysis</h3>
              </div>
              <span className="tiny-link">This year</span>
            </div>
            <MonthlyChart data={summary?.monthlyTrend || []} />
          </article>

          <article className="panel content-card chart-card summary-card">
            <div className="section-head chart-head">
              <div>
                <span className="section-kicker">Today's Leave Breakdown</span>
                <h3>Today summary</h3>
              </div>
              <span className="tiny-link">⋯</span>
            </div>
            <StatusChart items={summary?.statusBreakdown || []} donut />
          </article>

          <article className="panel content-card calendar-card wide-calendar">
            <CalendarMock leaves={(summary?.recentLeaves || [])} />
          </article>

          <article className="panel content-card chart-card recent-card">
            <div className="section-head chart-head">
              <div>
                <span className="section-kicker">Recent Leave Requests</span>
                <h3>Recent requests</h3>
              </div>
              <button type="button" className="tiny-link tiny-link-button" onClick={onSeeAll}>See All</button>
            </div>
            <div className="stack-list compact-stack">
              {(summary?.pendingQueue || leaves || []).slice(0, 3).map((leave) => (
                <MiniLeave key={leave._id} leave={leave} pending={leave.status === 'pending'} />
              ))}
              {((summary?.pendingQueue || leaves || []).length === 0) && (
                <EmptyState title="No recent activity" text="Requests will show up here." />
              )}
            </div>
          </article>
        </section>

        <section className="panel content-card table-card">
          <div className="section-head">
            <div>
              <span className="section-kicker">Your Leave Applications</span>
              <h3>Application history</h3>
            </div>
            <div className="table-filters">
                <input
                  className="inline-search"
                  placeholder="Search"
                  value={requestFilters.search}
                  onChange={(event) => onSearchChange(event.target.value)}
                />
                <button type="button" className="filter-chip" onClick={onLeaveTypeToggle}>
                  {leaveTypeLabelMap[requestFilters.leaveType] || 'All Types'}
                </button>
                <button type="button" className="filter-chip" onClick={onStatusToggle}>
                  {statusLabelMap[requestFilters.status] || 'All Status'}
                </button>
                <button type="button" className="filter-chip" onClick={onAppliedDateToggle}>
                  {sortLabelMap[requestFilters.sort] || 'Newest'}
                </button>
            </div>
          </div>

          <div className="request-table">
            {leaves.length === 0 ? (
              <EmptyState title="No requests available" text="Your requests will appear here." />
            ) : (
              leaves.map((leave) => (
                <TableRow
                  key={leave._id}
                  leave={leave}
                  onEdit={onEditLeave}
                  onDelete={onDeleteLeave}
                />
              ))
            )}
          </div>
        </section>

        {activeTab === 'apply' && (
          <section className="tab-panel-grid single">
            <article className="panel content-card form-card">
              <div className="section-head">
                <div>
                  <span className="section-kicker">Apply leave</span>
                  <h3>New request</h3>
                </div>
              </div>

              <form className="leave-form" onSubmit={handleLeaveSubmit}>
                {editingLeaveId && <div className="edit-banner">Editing existing request</div>}

                <label className="field">
                  <span>Leave type</span>
                  <select
                    value={leaveForm.leaveType}
                    onChange={(event) => setLeaveForm({ ...leaveForm, leaveType: event.target.value })}
                  >
                    <option value="casual">Casual</option>
                    <option value="sick">Sick</option>
                    <option value="earned">Earned</option>
                  </select>
                </label>

                <div className="dual-fields">
                  <label className="field">
                    <span>Start date</span>
                    <input
                      type="date"
                      value={leaveForm.startDate}
                      onChange={(event) => setLeaveForm({ ...leaveForm, startDate: event.target.value })}
                      required
                    />
                  </label>

                  <label className="field">
                    <span>End date</span>
                    <input
                      type="date"
                      value={leaveForm.endDate}
                      onChange={(event) => setLeaveForm({ ...leaveForm, endDate: event.target.value })}
                      required
                    />
                  </label>
                </div>

                <label className="field">
                  <span>Reason</span>
                  <textarea
                    rows="5"
                    value={leaveForm.reason}
                    onChange={(event) => setLeaveForm({ ...leaveForm, reason: event.target.value })}
                    placeholder="Short reason for leave"
                    required
                  />
                </label>

                <button type="submit" className="primary-btn" disabled={saving}>
                  {saving ? 'Saving...' : editingLeaveId ? 'Update request' : 'Submit request'}
                </button>
              </form>
            </article>
          </section>
        )}

        {activeTab === 'requests' && (
          <section className="tab-panel-grid single">
            <article className="panel content-card">
              <div className="section-head">
                <div>
                  <span className="section-kicker">History</span>
                  <h3>Request timeline</h3>
                </div>
              </div>

              <div className="request-stream">
                {leaves.length === 0 ? (
                  <EmptyState title="No requests available" text="Your requests will appear here." />
                ) : (
                  leaves.map((leave) => <RequestRow key={leave._id} leave={leave} showUser={isAdmin} />)
                )}
              </div>
            </article>
          </section>
        )}

        {activeTab === 'analytics' && (
          <section className="analytics-grid">
            <article className="panel content-card">
              <div className="section-head">
                <div>
                  <span className="section-kicker">Monthly</span>
                  <h3>Leave activity</h3>
                </div>
              </div>
              <MonthlyChart data={summary?.monthlyTrend || []} />
            </article>

            <article className="panel content-card">
              <div className="section-head">
                <div>
                  <span className="section-kicker">Type mix</span>
                  <h3>Leave type split</h3>
                </div>
              </div>
              <TypeChart items={summary?.typeBreakdown || []} />
            </article>
          </section>
        )}

        {activeTab === 'admin' && isAdmin && (
          <section className="tab-panel-grid single">
            <article className="panel content-card">
              <div className="section-head">
                <div>
                  <span className="section-kicker">Review queue</span>
                  <h3>Approve or reject requests</h3>
                </div>
              </div>

              <label className="field review-field">
                <span>Admin note</span>
                <textarea
                  rows="3"
                  value={reviewNote}
                  onChange={(event) => setReviewNote(event.target.value)}
                  placeholder="Optional note for the employee"
                />
              </label>

              <div className="request-stream">
                {(summary?.pendingQueue || []).length === 0 ? (
                  <EmptyState title="No pending leaves" text="Everything is already reviewed." />
                ) : (
                  summary.pendingQueue.map((leave) => (
                    <AdminReviewRow
                      key={leave._id}
                      leave={leave}
                      onAction={handleReview}
                      saving={saving}
                    />
                  ))
                )}
              </div>
            </article>
          </section>
        )}
      </main>
    </div>
  );
}

function StatCard({ label, value, tone }) {
  return (
    <article className={`stat-card tone-${tone}`}>
      <div className="stat-top">
        <span>{label}</span>
        <div className={`stat-icon tone-${tone}`} />
      </div>
      <strong>{value}</strong>
      <small>8 of 12</small>
    </article>
  );
}

function MonthlyChart({ data }) {
  const maxValue = Math.max(...data.map((item) => item.requested), 1);

  return (
    <div className="monthly-chart">
      {data.map((item) => {
        const height = Math.max((item.requested / maxValue) * 100, 8);

        return (
          <div className="monthly-column" key={`${item.label}-${item.key || item.label}`}>
            <div className="monthly-stack">
              <div className="monthly-value">{item.requested}</div>
              <div className="monthly-bar-track">
                <div className="monthly-bar-fill" style={{ height: `${height}%` }} />
              </div>
            </div>
            <span>{item.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function StatusChart({ items, donut = false }) {
  const total = items.reduce((sum, item) => sum + item.value, 0) || 1;

  if (donut) {
    const pending = items.find((item) => item.tone === 'pending')?.value || 0;
    const approved = items.find((item) => item.tone === 'approved')?.value || 0;
    const rejected = items.find((item) => item.tone === 'rejected')?.value || 0;
    const approvedPercent = (approved / total) * 100;
    const rejectedPercent = (rejected / total) * 100;

    return (
      <div className="donut-summary">
        <div
          className="donut-ring"
          style={{
            background: `conic-gradient(#4a86e8 0 ${approvedPercent}%, #f5bd57 ${approvedPercent}% ${approvedPercent + (pending / total) * 100}%, #ea5c78 ${approvedPercent + (pending / total) * 100}% ${approvedPercent + (pending / total) * 100 + rejectedPercent}%, #edf3fb 0 100%)`,
          }}
        >
          <div className="donut-ring-inner">
            <strong>{items.reduce((sum, item) => sum + item.value, 0)}</strong>
            <span>requests</span>
          </div>
        </div>

        <div className="donut-legend">
          {items.map((item) => (
            <div className="legend-row" key={item.label}>
              <span className={`legend-dot ${item.tone}`} />
              <div>
                <strong>{item.label}</strong>
                <small>{item.value} requests</small>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="status-chart">
      {items.map((item) => {
        const width = (item.value / total) * 100;
        return (
          <div className="status-row" key={item.label}>
            <div className="status-row-head">
              <span>{item.label}</span>
              <strong>{item.value}</strong>
            </div>
            <div className="progress-track">
              <div className={`progress-fill ${item.tone}`} style={{ width: `${width}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MiniLeave({ leave, pending = false }) {
  return (
    <div className="mini-leave">
      <div className={`mini-icon ${pending ? 'pending' : 'approved'}`} />
      <div>
        <strong>{leave.leaveType.toUpperCase()} Leave</strong>
        <small>{formatDateRange(leave.startDate, leave.endDate)}</small>
      </div>
      <span className={`mini-pill ${leave.status}`}>{pending ? 'Pending' : `${leave.days} Days`}</span>
    </div>
  );
}

function TableRow({ leave, onEdit, onDelete }) {
  return (
    <div className="table-row">
      <span className="table-id">{String(leave._id).slice(-6)}</span>
      <span>{leave.leaveType.toUpperCase()}</span>
      <span>{leave.days} Days</span>
      <span>{new Date(leave.createdAt).toLocaleDateString()}</span>
      <span>{leave.user?.name || 'Ahmed Ali'}</span>
      <span><StatusBadge status={leave.status} /></span>
      <span className="table-actions">
        <button type="button" className="icon-btn" onClick={() => onEdit(leave)} aria-label="Edit leave request">
          ✎
        </button>
        <button type="button" className="icon-btn danger" onClick={() => onDelete(leave._id)} aria-label="Delete leave request">
          🗑
        </button>
      </span>
    </div>
  );
}

function CalendarMock() {
  const days = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  const [current, setCurrent] = useState(() => new Date());

  function prevMonth() {
    setCurrent((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  }

  function nextMonth() {
    setCurrent((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  }

  const year = current.getFullYear();
  const month = current.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const leadingBlanks = firstDay.getDay();
  const totalDays = lastDay.getDate();

  const grid = [];
  for (let i = 0; i < leadingBlanks; i += 1) grid.push(null);
  for (let d = 1; d <= totalDays; d += 1) grid.push(d);

  return (
    <div>
      <div className="calendar-head">
        <strong>{firstDay.toLocaleString(undefined, { month: 'long' })} {year}</strong>
        <div className="calendar-arrows">
          <button type="button" onClick={prevMonth} aria-label="Previous month">‹</button>
          <button type="button" onClick={nextMonth} aria-label="Next month">›</button>
        </div>
      </div>

      <div className="calendar-grid">
        <div className="calendar-days">
          {days.map((day) => <span key={day}>{day}</span>)}
        </div>
        <div className="calendar-cells">
          {grid.map((day, index) => (
            <div key={`${day || 'empty'}-${index}`} className={day ? 'calendar-cell' : 'calendar-cell empty'}>
              {day || ''}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ConfirmModal({ visible }) {
  if (!visible) return null;
  return (
    <div className="panel" style={{position:'fixed', left:'50%', top:'20%', transform:'translateX(-50%)', zIndex:80, padding:20, minWidth:280}} role="status" aria-live="polite">
      <strong>Request submitted</strong>
      <p>Your leave request has been submitted and is pending review.</p>
    </div>
  );
}

function TypeChart({ items }) {
  const maxValue = Math.max(...items.map((item) => item.value), 1);

  return (
    <div className="type-chart">
      {items.map((item) => {
        const width = (item.value / maxValue) * 100;
        return (
          <div className="type-row" key={item.label}>
            <div className="type-row-head">
              <span>{item.label}</span>
              <strong>{item.value} days</strong>
            </div>
            <div className="progress-track">
              <div className="progress-fill blue" style={{ width: `${width}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function RequestRow({ leave, showUser }) {
  return (
    <div className="request-row">
      <div className="request-main">
        <div className="request-title">
          <strong>{leave.leaveType.toUpperCase()}</strong>
          {showUser && leave.user?.name && <span>{leave.user.name}</span>}
        </div>
        <p>{leave.reason}</p>
        <small>{formatDateRange(leave.startDate, leave.endDate)}</small>
      </div>
      <div className="request-side">
        <StatusBadge status={leave.status} />
        <span>{leave.days} day{leave.days > 1 ? 's' : ''}</span>
      </div>
    </div>
  );
}

function AdminReviewRow({ leave, onAction, saving }) {
  return (
    <div className="request-row admin-row">
      <div className="request-main">
        <div className="request-title">
          <strong>{leave.user?.name || 'Employee'}</strong>
          <span>{leave.leaveType.toUpperCase()}</span>
        </div>
        <p>{leave.reason}</p>
        <small>{formatDateRange(leave.startDate, leave.endDate)} · {leave.days} days</small>
      </div>
      <div className="review-actions">
        <button type="button" className="approve-btn" onClick={() => onAction(leave._id, 'approved')} disabled={saving}>
          Approve
        </button>
        <button type="button" className="reject-btn" onClick={() => onAction(leave._id, 'rejected')} disabled={saving}>
          Reject
        </button>
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  const labelMap = {
    pending: 'Pending Review',
    approved: 'Approved',
    rejected: 'Rejected',
  };

  return <span className={`status-badge ${status}`}>{labelMap[status] || status}</span>;
}

function EmptyState({ title, text }) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}

function formatDateRange(startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 'Invalid dates';
  }

  return `${start.toLocaleDateString()} - ${end.toLocaleDateString()}`;
}

export default App;
