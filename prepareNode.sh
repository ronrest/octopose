# !/bin/bash
# ##############################################################################
# Prepare the terminal session to safely use the desired version of Node.
# NOTE: This is a somewhat hacky solution to get Codex CLI to work with 
#       pnpm, and nvm.
#
# USING:
# ```bash
# source ./prepareNode.sh
# <COMMAND1>
# <COMMAND2>
# ```
# ##############################################################################

# 1. Ensure we are using correct version of NVM
#    By sourcing the nvm.sh file.
. $HOME/.nvm/nvm.sh

# # 2. Ensure correct node bin directory path is attached to the PATH environment variable.
# #    NOTE: This step is a temporary hack to deal with a current bug in Cursor, which 
# #          currently forcefully uses a bundled version of Node, instead of the 
# #          desired node version defined in the project, or operating system. 
# #          Even running `nvm use` alone does not change to the desired node version.
# AAA=$(nvm which --silent 2>/dev/null || nvm which --silent default 2>/dev/null)
# TEMP_NODE_BIN_PATH=$(dirname "${AAA}")
# export PATH="${TEMP_NODE_BIN_PATH}:${PATH}"

echo "INITIALIZED NVM USING SHELL (${SHELL}${shellid}) AT: $(date) " >> commands.log

# 3. Use the desired project version of node.
nvm use

# 4. Now it is ready to run commands in the same terminal session. 
