const express = require('express');
const axios = require('axios');
const Log = require('./logging-middleware/logger');
const { getAuthToken, BASE_URL } = require('./auth');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

function getOptimalSchedule(vehicles, maxHours) {
    const n = vehicles.length;
    const dp = Array.from({ length: n + 1 }, () => Array(maxHours + 1).fill(0));

    for (let i = 1; i <= n; i++) {
        const vehicle = vehicles[i - 1];
        const duration = vehicle.Duration;
        const impact = vehicle.Impact;

        for (let w = 0; w <= maxHours; w++) {
            if (duration <= w) {
                dp[i][w] = Math.max(dp[i - 1][w], dp[i - 1][w - duration] + impact);
            } else {
                dp[i][w] = dp[i - 1][w];
            }
        }
    }

    let currentWeight = maxHours;
    const selectedTasks = [];

    for (let i = n; i > 0; i--) {
        if (dp[i][currentWeight] !== dp[i - 1][currentWeight]) {
            const vehicle = vehicles[i - 1];
            selectedTasks.push(vehicle.TaskID);
            currentWeight -= vehicle.Duration;
        }
    }

    return {
        maxImpact: dp[n][maxHours],
        scheduledTaskIDs: selectedTasks
    };
}

app.get('/api/schedule', async (req, res) => {
    Log('backend', 'info', 'handler', 'Received request to generate vehicle schedules.');

    try {
        const token = await getAuthToken();
        const headers = { 'Authorization': `Bearer ${token}` };

        const depotResponse = await axios.get(`${BASE_URL}/depots`, { headers });
        const depots = depotResponse.data.depots;

        Log('backend', 'debug', 'api', `Successfully fetched ${depots.length} depots.`);

        const vehicleResponse = await axios.get(`${BASE_URL}/vehicles`, { headers });
        const vehicles = vehicleResponse.data.vehicles;

        Log('backend', 'debug', 'api', `Successfully fetched ${vehicles.length} vehicles.`);

        const finalSchedules = depots.map(depot => {
            const result = getOptimalSchedule(vehicles, depot.MechanicHours);
            return {
                DepotID: depot.ID,
                MechanicHoursBudget: depot.MechanicHours,
                TotalImpactAchieved: result.maxImpact,
                AssignedTasks: result.scheduledTaskIDs
            };
        });

        Log('backend', 'info', 'service', 'Successfully calculated optimal schedules for all depots.');

        res.status(200).json({
            status: 'success',
            data: finalSchedules
        });
    } catch (error) {
        Log('backend', 'error', 'handler', `Failed to generate schedules: ${error.message}`);
        res.status(500).json({
            status: 'error',
            message: 'Failed to generate schedules due to an upstream API error or processing failure.'
        });
    }
});

app.listen(PORT, () => {
    Log('backend', 'info', 'config', `Server successfully started on port ${PORT}`);
});