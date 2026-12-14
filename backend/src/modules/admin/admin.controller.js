const { ok, created } = require('../../utils/response');
const service = require('./admin.service');

exports.me = (req, res) => ok(res, { id: req.user.id, role: req.user.role });
exports.stats = async (req, res) => ok(res, await service.stats());
exports.reports = async (req, res) => ok(res, await service.reports(req.query));
exports.report = async (req, res) => ok(res, await service.report(req.params.id));
exports.users = async (req, res) => ok(res, await service.users(req.query));
exports.updateReport = async (req, res) => ok(res, await service.updateReport(req.params.id, req.body));
exports.updateUser = async (req, res) => ok(res, await service.updateUser(req.params.id, req.body.status));
exports.interests = async (req, res) => ok(res, await service.interests(req.query));
exports.createInterest = async (req, res) => created(res, await service.createInterest(req.body.name));
exports.updateInterest = async (req, res) => ok(res, await service.updateInterest(req.params.id, req.body.name));
exports.deleteInterest = async (req, res) => ok(res, await service.deleteInterest(req.params.id));
