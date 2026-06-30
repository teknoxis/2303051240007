const axios = require('axios');
const { getAuthToken } = require('../auth');

const LOG_API_URL = 'http://4.224.186.213/evaluation-service/logs';

async function Log(stack, level, pkgName, message) {
    try {
        let cleanMsg = message || '';
        if (cleanMsg.length > 48) {
            cleanMsg = cleanMsg.substring(0, 45) + '...';
        }

        let cleanPkg = (pkgName || '').toLowerCase();
        if (cleanPkg !== 'config' && cleanPkg !== 'handler') {
            cleanPkg = 'handler';
        }

        const token = await getAuthToken();
        const response = await axios.post(LOG_API_URL, {
            stack: stack.toLowerCase(),
            level: level.toLowerCase(),
            package: cleanPkg,
            message: cleanMsg
        }, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        console.log(`Log saved: [${level}] ${cleanMsg} (${response.data.logID})`);
    } catch (error) {
        console.error(`Failed to send log: ${error.message}`);
    }
}

module.exports = Log;
