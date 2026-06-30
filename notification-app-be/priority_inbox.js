const axios = require('axios');
const { getAuthToken, BASE_URL } = require('./auth');

const TYPE_WEIGHTS = {
    'Placement': 3,
    'Result': 2,
    'Event': 1
};

function getWeight(type) {
    return TYPE_WEIGHTS[type] || 0;
}

async function getPriorityNotifications(limit = 10) {
    try {
        const token = await getAuthToken();
        const response = await axios.get(`${BASE_URL}/notifications`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const notifications = response.data.notifications;

        notifications.sort((a, b) => {
            const weightA = getWeight(a.Type);
            const weightB = getWeight(b.Type);

            if (weightA !== weightB) {
                return weightB - weightA;
            }

            return new Date(b.Timestamp) - new Date(a.Timestamp);
        });

        return notifications.slice(0, limit);
    } catch (error) {
        console.error('Failed to get priority notifications:', error.message);
        throw error;
    }
}

if (require.main === module) {
    getPriorityNotifications(10)
        .then(top10 => {
            console.log(JSON.stringify(top10, null, 2));
        })
        .catch(err => {
            console.error(err);
        });
}

module.exports = { getPriorityNotifications };
