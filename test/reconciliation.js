'use strict';

var assert = require('assert');
var Validator = require('../lib').Validator;

describe('Reconciliation regressions', function () {

  describe('boundary semantics', function () {
    var validator;
    beforeEach(function () {
      validator = new Validator();
    });
    it('exclusiveMinimum (number form) rejects the boundary', function () {
      assert.strictEqual(validator.validate(5, {exclusiveMinimum: 5}).valid, false);
      assert.strictEqual(validator.validate(5.01, {exclusiveMinimum: 5}).valid, true);
    });
    it('exclusiveMinimum (boolean form) rejects the boundary', function () {
      assert.strictEqual(validator.validate(5, {minimum: 5, exclusiveMinimum: true}).valid, false);
    });
    it('minimum accepts the boundary', function () {
      assert.strictEqual(validator.validate(5, {minimum: 5}).valid, true);
      assert.strictEqual(validator.validate(4.99, {minimum: 5}).valid, false);
    });
    it('maximum/exclusiveMaximum treat the boundary oppositely', function () {
      assert.strictEqual(validator.validate(5, {maximum: 5}).valid, true);
      assert.strictEqual(validator.validate(5, {exclusiveMaximum: 5}).valid, false);
      assert.strictEqual(validator.validate(5, {maximum: 5, exclusiveMaximum: true}).valid, false);
    });
  });

  describe('unresolvable $ref', function () {
    var validator;
    beforeEach(function () {
      validator = new Validator();
    });
    it('reports an error instead of throwing (local pointer)', function () {
      var res;
      assert.doesNotThrow(function () {
        res = validator.validate({a: 1}, {$ref: '#/definitions/missing', definitions: {}});
      });
      assert.strictEqual(res.valid, false);
      assert.strictEqual(res.errors.length, 1);
      assert.strictEqual(res.errors[0].name, '$ref');
      assert(/no such schema/.test(res.errors[0].message));
    });
    it('reports an error instead of throwing (unknown document)', function () {
      var res = validator.validate({a: 1}, {$ref: 'missing-schema.json'});
      assert.strictEqual(res.valid, false);
      assert(/no such schema/.test(res.errors[0].message));
    });
    it('reports an error for nested unresolvable refs', function () {
      var res = validator.validate({a: 1}, {properties: {a: {$ref: '#/definitions/missing'}}});
      assert.strictEqual(res.valid, false);
      assert.strictEqual(res.errors[0].property, 'instance.a');
    });
    it('reports an error for unresolvable refs in array items', function () {
      var res = validator.validate([1], {items: {$ref: 'missing-schema.json#/x'}});
      assert.strictEqual(res.valid, false);
      assert.strictEqual(res.errors[0].property, 'instance[0]');
    });
    it('never silently passes and never throws across a large batch', function () {
      var threw = 0;
      var silent = 0;
      for (var i = 0; i < 1000; i++) {
        try {
          var res = validator.validate({a: i}, {properties: {a: {$ref: 'nowhere.json'}}});
          if (res.valid) silent++;
        } catch (e) {
          threw++;
        }
      }
      assert.strictEqual(threw, 0);
      assert.strictEqual(silent, 0);
    });
  });

  describe('document scope', function () {
    it('resolves colliding definition ids against the document being validated', function () {
      var validator = new Validator();
      validator.addSchema({
        $id: '/refund.json',
        definitions: {amt: {$id: 'amt', type: 'integer'}},
        properties: {amount: {$ref: 'amt'}},
      });
      validator.addSchema({
        $id: '/reimburse.json',
        definitions: {amt: {$id: 'amt', type: 'string'}},
        properties: {amount: {$ref: 'amt'}},
      });
      assert.strictEqual(validator.validate({amount: 5}, {$ref: '/refund.json'}).valid, true);
      assert.strictEqual(validator.validate({amount: 'x'}, {$ref: '/refund.json'}).valid, false);
      assert.strictEqual(validator.validate({amount: 'x'}, {$ref: '/reimburse.json'}).valid, true);
      assert.strictEqual(validator.validate({amount: 5}, {$ref: '/reimburse.json'}).valid, false);
    });
    it('resolves pointer references across registered documents', function () {
      var validator = new Validator();
      validator.addSchema({$id: '/common.json', definitions: {amt: {type: 'number', minimum: 0}}});
      validator.addSchema({$id: '/reimburse.json', properties: {amount: {$ref: '/common.json#/definitions/amt'}}});
      assert.strictEqual(validator.validate({amount: 5}, {$ref: '/reimburse.json'}).valid, true);
      assert.strictEqual(validator.validate({amount: -1}, {$ref: '/reimburse.json'}).valid, false);
    });
    it('does not leak state across consecutive batches', function () {
      var validator = new Validator();
      var s1 = {id: 'rules', definitions: {amt: {type: 'integer'}}, properties: {amount: {$ref: '#/definitions/amt'}}};
      var s2 = {id: 'rules', definitions: {amt: {type: 'string'}}, properties: {amount: {$ref: '#/definitions/amt'}}};
      for (var batch = 0; batch < 20; batch++) {
        var schema = batch % 2 ? s2 : s1;
        for (var i = 0; i < 50; i++) {
          assert.strictEqual(validator.validate({amount: batch % 2 ? 'x' : 5}, schema).valid, true);
          assert.strictEqual(validator.validate({amount: batch % 2 ? 5 : 'x'}, schema).valid, false);
        }
      }
    });
  });

  describe('error locations', function () {
    it('points at the exact row and column', function () {
      var validator = new Validator();
      var schema = {properties: {lines: {items: {properties: {amount: {type: 'integer'}}}}}};
      var res = validator.validate({lines: [{amount: 1}, {amount: 2}, {amount: 'x'}]}, schema);
      assert.strictEqual(res.errors.length, 1);
      assert.strictEqual(res.errors[0].property, 'instance.lines[2].amount');
      assert.deepStrictEqual(res.errors[0].path, ['lines', 2, 'amount']);
      assert.strictEqual(res.errors[0].instance, 'x');
    });
    it('replays identical results for identical input', function () {
      var validator = new Validator();
      var schema = {properties: {amount: {type: 'number', minimum: 5}}, required: ['amount']};
      var items = [];
      for (var i = 0; i < 2000; i++) {
        items.push({amount: i % 7 === 0 ? 1 : i});
      }
      var run = function () {
        return items.map(function (item) {
          return validator.validate(item, schema).errors.map(function (e) {
            return e.property + '|' + e.message;
          }).join(';');
        });
      };
      assert.deepStrictEqual(run(), run());
    });
  });
});
