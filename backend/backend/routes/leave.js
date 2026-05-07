const router = require('express').Router();
const auth   = require('../middleware/auth');
const Leave  = require('../models/Leave');
const User   = require('../models/User');

function normalizeQuery(value) {
  return String(value || '').trim().toLowerCase();
}

function matchesSearch(leave, search) {
  if (!search) {
    return true;
  }

  const haystack = [
    leave.leaveType,
    leave.status,
    leave.reason,
    leave.user?.name,
    leave.user?.email,
    String(leave.days),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return haystack.includes(search);
}

function applyLeaveFilters(leaves, query = {}) {
  const search = normalizeQuery(query.search);
  const leaveType = normalizeQuery(query.leaveType);
  const status = normalizeQuery(query.status);
  const sort = normalizeQuery(query.sort);

  const filtered = leaves.filter((leave) => {
    const matchesType = !leaveType || leaveType === 'all' || leave.leaveType === leaveType;
    const matchesStatus = !status || status === 'all' || leave.status === status;

    return matchesType && matchesStatus && matchesSearch(leave, search);
  });

  filtered.sort((left, right) => {
    const leftDate = new Date(left.createdAt).getTime();
    const rightDate = new Date(right.createdAt).getTime();

    return sort === 'oldest' ? leftDate - rightDate : rightDate - leftDate;
  });

  return filtered;
}

async function fetchLeavesForUser(userId, isAdmin) {
  const query = isAdmin ? {} : { user: userId };

  return Leave.find(query)
    .populate('user', 'name email role leaveBalance')
    .sort('-createdAt');
}

function calculateDays(startDate, endDate) {
  return Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24)) + 1;
}

async function ensureNoOverlappingLeave(userId, startDate, endDate, leaveId) {
  return Leave.findOne({
    _id: { $ne: leaveId },
    user: userId,
    status: { $in: ['pending', 'approved'] },
    startDate: { $lte: endDate },
    endDate: { $gte: startDate },
  });
}

router.post('/apply', auth, async (req, res) => {
  try {
    const { leaveType, startDate, endDate, reason } = req.body;
    if (!leaveType || !startDate || !endDate || !reason) {
      return res.status(400).json({ message: 'All leave fields are required' });
    }

    const start = new Date(startDate);
    const end   = new Date(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      return res.status(400).json({ message: 'Invalid date range' });
    }

    const days = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.leaveBalance < days) {
      return res.status(400).json({ message: 'Insufficient leave balance' });
    }

    const overlappingLeave = await Leave.findOne({
      user: req.user.id,
      status: { $in: ['pending', 'approved'] },
      startDate: { $lte: end },
      endDate: { $gte: start },
    });

    if (overlappingLeave) {
      return res.status(400).json({ message: 'Leave request overlaps with an existing request' });
    }

    const leave = await Leave.create({
      user: req.user.id, leaveType, startDate, endDate, days, reason
    });
    res.json(leave);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

router.get('/my', auth, async (req, res) => {
  try {
    const leaves = await fetchLeavesForUser(req.user.id, false);
    res.json(applyLeaveFilters(leaves, req.query));
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

router.get('/all', auth, async (req, res) => {
  try {
    if (req.user.role !== 'admin')
      return res.status(403).json({ message: 'Access denied' });
    const leaves = await fetchLeavesForUser(req.user.id, true);
    res.json(applyLeaveFilters(leaves, req.query));
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});;

router.put('/:id/status', auth, async (req, res) => {
  try {
    if (req.user.role !== 'admin')
      return res.status(403).json({ message: 'Access denied' });
    const { status, adminComment } = req.body;
    if (!['pending', 'approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const leave = await Leave.findById(req.params.id).populate('user', 'name email leaveBalance');
    if (!leave) {
      return res.status(404).json({ message: 'Leave request not found' });
    }

    const user = await User.findById(leave.user._id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const previousStatus = leave.status;

    if (status === 'approved' && previousStatus !== 'approved' && user.leaveBalance < leave.days) {
      return res.status(400).json({ message: 'User does not have enough leave balance' });
    }

    if (previousStatus === 'approved' && status !== 'approved') {
      await User.findByIdAndUpdate(leave.user._id, { $inc: { leaveBalance: leave.days } });
    }

    if (previousStatus !== 'approved' && status === 'approved') {
      await User.findByIdAndUpdate(leave.user._id, { $inc: { leaveBalance: -leave.days } });
    }

    leave.status = status;
    leave.adminComment = adminComment || '';
    await leave.save();

    const updatedLeave = await Leave.findById(leave._id).populate('user', 'name email role leaveBalance');
    res.json(updatedLeave);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

router.put('/:id', auth, async (req, res) => {
  try {
    const { leaveType, startDate, endDate, reason } = req.body;
    if (!leaveType || !startDate || !endDate || !reason) {
      return res.status(400).json({ message: 'All leave fields are required' });
    }

    const leave = await Leave.findById(req.params.id);
    if (!leave) {
      return res.status(404).json({ message: 'Leave request not found' });
    }

    const isOwner = leave.user.toString() === req.user.id;
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied' });
    }

    const nextStart = new Date(startDate);
    const nextEnd = new Date(endDate);
    if (Number.isNaN(nextStart.getTime()) || Number.isNaN(nextEnd.getTime()) || nextEnd < nextStart) {
      return res.status(400).json({ message: 'Invalid date range' });
    }

    const nextDays = calculateDays(nextStart, nextEnd);
    const user = await User.findById(leave.user);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const overlappingLeave = await ensureNoOverlappingLeave(leave.user, nextStart, nextEnd, leave._id);
    if (overlappingLeave) {
      return res.status(400).json({ message: 'Leave request overlaps with an existing request' });
    }

    const previousDays = leave.days;
    const previousStatus = leave.status;

    if (previousStatus === 'approved') {
      const availableBalance = user.leaveBalance + previousDays;
      if (availableBalance < nextDays) {
        return res.status(400).json({ message: 'User does not have enough leave balance' });
      }

      await User.findByIdAndUpdate(user._id, { $inc: { leaveBalance: previousDays - nextDays } });
    }

    leave.leaveType = leaveType;
    leave.startDate = nextStart;
    leave.endDate = nextEnd;
    leave.days = nextDays;
    leave.reason = reason;
    await leave.save();

    const updatedLeave = await Leave.findById(leave._id).populate('user', 'name email role leaveBalance');
    res.json(updatedLeave);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

router.delete('/:id', auth, async (req, res) => {
  try {
    const leave = await Leave.findById(req.params.id);
    if (!leave) {
      return res.status(404).json({ message: 'Leave request not found' });
    }

    const isOwner = leave.user.toString() === req.user.id;
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied' });
    }

    if (leave.status === 'approved') {
      await User.findByIdAndUpdate(leave.user, { $inc: { leaveBalance: leave.days } });
    }

    await Leave.findByIdAndDelete(leave._id);
    res.json({ message: 'Leave request deleted successfully' });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

module.exports = router;
