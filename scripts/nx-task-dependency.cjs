// Nx 23 graphs store prerequisite IDs as strings; Nx 24 stores { id } edges.
const taskDependencyId = edge => {
    const id = typeof edge === 'string' ? edge : edge?.id;
    return typeof id === 'string' && id.length > 0 ? id : undefined;
};

module.exports = { taskDependencyId };
