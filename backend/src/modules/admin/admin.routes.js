const router = require('express').Router();
const h = require('../../utils/asyncHandler');
const validate = require('../../middlewares/validate');
const { requireAuth, requireRole } = require('../../middlewares/auth');
const schema = require('./admin.validation');
const ctrl = require('./admin.controller');

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
}, requireAuth, requireRole('admin'));

router.get('/me', ctrl.me);
router.get('/stats', h(ctrl.stats));
router.get('/reports', validate({ query: schema.reports }), h(ctrl.reports));
router.get('/reports/:id', validate({ params: schema.id }), h(ctrl.report));
router.patch('/reports/:id/status', validate({ params: schema.id, body: schema.reportStatus }), h(ctrl.updateReport));
router.get('/users', validate({ query: schema.users }), h(ctrl.users));
router.patch('/users/:id/status', validate({ params: schema.id, body: schema.userStatus }), h(ctrl.updateUser));
router.get('/interests', validate({ query: schema.interests }), h(ctrl.interests));
router.post('/interests', validate({ body: schema.interestBody }), h(ctrl.createInterest));
router.put('/interests/:id', validate({ params: schema.interestId, body: schema.interestBody }), h(ctrl.updateInterest));
router.delete('/interests/:id', validate({ params: schema.interestId }), h(ctrl.deleteInterest));

module.exports = router;
