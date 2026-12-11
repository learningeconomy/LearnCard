import assert from 'node:assert/strict';

export const targetId = 'network-brain-service:build-cache-declarations-pilot';
const auditedDependencies = new Set(['types:build', 'helpers:build', 'core:build']);

// Keep the complete task graph, including prerequisites. In particular,
// dependentTasksOutputFiles needs those tasks in the graph to hash their bytes.
export function validateGraph(graph) {
    const tasks = graph?.tasks?.tasks;
    const dependencies = graph?.tasks?.dependencies;
    assert.ok(tasks && typeof tasks === 'object' && tasks[targetId], 'Missing Brain pilot target');
    assert.ok(
        Array.isArray(dependencies?.[targetId]) && dependencies[targetId].length > 0,
        'Expected Brain prerequisite tasks'
    );
    for (const task of Object.values(tasks)) {
        assert.ok(task?.id && task?.target?.project && task?.target?.target, 'Invalid task');
        const config =
            graph.graph?.nodes?.[task.target.project]?.data?.targets?.[task.target.target];
        assert.ok(config, `Missing target definition for ${task.id}`);
        if (task.id === targetId) assert.equal(config.cache, true, 'Pilot must be cacheable');
        else {
            assert.equal(task.target.target, 'build', `Unexpected prerequisite target: ${task.id}`);
            if (!auditedDependencies.has(task.id))
                assert.notEqual(
                    config.cache,
                    true,
                    `Unexpected cacheable prerequisite: ${task.id}`
                );
        }
    }
    return Object.keys(tasks).sort();
}

export function verifySource(actual, expected) {
    assert.match(expected ?? '', /^[a-f0-9]{40}$/);
    assert.equal(actual, expected, 'Benchmark checkout differs from frozen event head');
}
