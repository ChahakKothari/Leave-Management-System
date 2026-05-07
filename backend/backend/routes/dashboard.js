const router = require('express').Router();
const auth = require('../middleware/auth');
const Leave = require('../models/Leave');

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function buildEmptyMonthSeries(count = 6) {
  const months = [];
  const now = new Date();

  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    months.push({
      key: `${date.getFullYear()}-${date.getMonth()}`,
      label: MONTH_LABELS[date.getMonth()],
      requested: 0,
      approved: 0,
      rejected: 0,
      pending: 0,
    });
  }

  return months;
}

router.get('/summary', auth, async (req, res) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const query = isAdmin ? {} : { user: req.user.id };

    const leaves = await Leave.find(query)
      .populate('user', 'name email role')
      .sort('-createdAt');

    const summary = {
      totalRequests: leaves.length,
      pendingCount: leaves.filter((leave) => leave.status === 'pending').length,
      approvedCount: leaves.filter((leave) => leave.status === 'approved').length,
      rejectedCount: leaves.filter((leave) => leave.status === 'rejected').length,
      takenDays: leaves
        .filter((leave) => leave.status === 'approved')
        .reduce((total, leave) => total + leave.days, 0),
      leaveBalance: req.user.leaveBalance,
    };

    const typeBreakdownMap = { sick: 0, casual: 0, earned: 0 };
    const monthSeries = buildEmptyMonthSeries();

    leaves.forEach((leave) => {
      typeBreakdownMap[leave.leaveType] += leave.days;

      const createdAt = new Date(leave.createdAt);
      const monthKey = `${createdAt.getFullYear()}-${createdAt.getMonth()}`;
      const bucket = monthSeries.find((item) => item.key === monthKey);

      if (bucket) {
        bucket.requested += 1;
        bucket[leave.status] += 1;
      }
    });

    const statusBreakdown = [
      { label: 'Pending', value: summary.pendingCount, tone: 'pending' },
      { label: 'Approved', value: summary.approvedCount, tone: 'approved' },
      { label: 'Rejected', value: summary.rejectedCount, tone: 'rejected' },
    ];

    const typeBreakdown = Object.entries(typeBreakdownMap).map(([label, value]) => ({
      label: label.charAt(0).toUpperCase() + label.slice(1),
      value,
    }));

    const pendingQueue = isAdmin
      ? leaves.filter((leave) => leave.status === 'pending').slice(0, 5)
      : [];

    const recentLeaves = leaves.slice(0, 6);

    res.json({
      summary,
      monthlyTrend: monthSeries,
      statusBreakdown,
      typeBreakdown,
      recentLeaves,
      pendingQueue,
      isAdmin,
    });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

module.exports = router;