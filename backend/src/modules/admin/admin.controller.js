const { ok } = require('../../utils/response');
const service = require('./admin.service');

exports.me = (req, res) => ok(res, { id: req.user.id, role: req.user.role });
exports.stats = async (req, res) => ok(res, await service.stats());
exports.reports = async (req, res) => ok(res, await service.reports(req.query));
exports.report = async (req, res) => ok(res, await service.report(req.params.id));
exports.users = async (req, res) => ok(res, await service.users(req.query));
exports.updateReport = async (req, res) => ok(res, await service.updateReport(req.params.id, req.body));
exports.updateUser = async (req, res) => ok(res, await service.updateUser(req.params.id, req.body.status));
