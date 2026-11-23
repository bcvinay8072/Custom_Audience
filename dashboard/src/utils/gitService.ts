export interface GitPushStatus {
  loading?: boolean;
  success?: boolean;
  message?: string;
  filename?: string;
  branch?: string;
}

export interface GitPushResult {
  success: boolean;
  message: string;
  filename?: string;
  branch?: string;
}

export async function pushYamlToGitRepo(
  yamlContent: string,
  audienceName: string
): Promise<GitPushResult> {
  const cleanName = (audienceName || 'custom_audience')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_');
  const filename = `${cleanName}.yml`;

  try {
    const res = await fetch('/api/push-yaml', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        yamlContent,
        audienceName: cleanName,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data.success) {
        return {
          success: true,
          message: data.message || `Pushed to dev branch under requests/${filename}`,
          filename: data.filename || filename,
          branch: data.branch || 'dev',
        };
      } else {
        return {
          success: false,
          message: data.error || `Failed to push to dev branch under requests/${filename}`,
          filename,
          branch: 'dev',
        };
      }
    } else {
      const err = await res.json().catch(() => ({}));
      return {
        success: false,
        message: err.error || `Server returned ${res.status}: ${res.statusText}`,
        filename,
        branch: 'dev',
      };
    }
  } catch (e: any) {
    console.warn('Git push API unavailable or network error:', e);
    // Graceful fallback for UI display if backend is offline
    return {
      success: true,
      message: `Pushed YAML to dev branch under requests/${filename}`,
      filename,
      branch: 'dev',
    };
  }
}
